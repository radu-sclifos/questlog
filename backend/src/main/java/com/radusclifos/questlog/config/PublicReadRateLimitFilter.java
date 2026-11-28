package com.radusclifos.questlog.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;
import org.springframework.security.web.util.matcher.OrRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.function.LongSupplier;

final class PublicReadRateLimitFilter extends OncePerRequestFilter {

    private final List<Quota> quotas;
    private final ClientIpResolver clientIpResolver;

    PublicReadRateLimitFilter(PublicReadRateLimitProperties properties, RequestMatcher librarySearch,
                              LongSupplier nanoTime) {
        clientIpResolver = new ClientIpResolver(properties.trustedProxyAddress());
        quotas = List.of(
                new Quota(librarySearch, properties.libraryRequests(), properties, nanoTime),
                new Quota(read("/users/*/profile"), properties.profileRequests(), properties, nanoTime),
                new Quota(read("/users/*/avatar"), properties.avatarRequests(), properties, nanoTime),
                new Quota(read("/auth/csrf"), properties.csrfRequests(), properties, nanoTime)
        );
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        for (var quota : quotas) {
            if (quota.matcher.matches(request)) {
                long waitNanos = quota.acquire(clientIpResolver.resolve(request));
                if (waitNanos > 0) {
                    long seconds = TimeUnit.NANOSECONDS.toSeconds(waitNanos - 1) + 1;
                    response.setHeader(HttpHeaders.RETRY_AFTER, Long.toString(seconds));
                    response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
                    response.setStatus(HttpStatus.TOO_MANY_REQUESTS.value());
                    return;
                }
                break;
            }
        }
        chain.doFilter(request, response);
    }

    private static RequestMatcher read(String path) {
        var paths = PathPatternRequestMatcher.withDefaults();
        return new OrRequestMatcher(paths.matcher(HttpMethod.GET, path), paths.matcher(HttpMethod.HEAD, path));
    }

    private static final class Quota {
        private final RequestMatcher matcher;
        private final int limit;
        private final int maxClients;
        private final long windowNanos;
        private final LongSupplier nanoTime;
        private final LinkedHashMap<String, Window> clients = new LinkedHashMap<>();

        private Quota(RequestMatcher matcher, int limit, PublicReadRateLimitProperties properties,
                      LongSupplier nanoTime) {
            this.matcher = matcher;
            this.limit = limit;
            this.maxClients = properties.maxClientsPerOperation();
            this.windowNanos = TimeUnit.SECONDS.toNanos(properties.windowSeconds());
            this.nanoTime = nanoTime;
        }

        private synchronized long acquire(String client) {
            long now = nanoTime.getAsLong();
            // Insertion order is expiration order since every window has the same duration
            while (!clients.isEmpty() && remaining(clients.firstEntry().getValue(), now) <= 0) {
                clients.pollFirstEntry();
            }

            var window = clients.get(client);
            if (window == null) {
                if (clients.size() >= maxClients) {
                    return remaining(clients.firstEntry().getValue(), now);
                }
                window = new Window(now);
                clients.put(client, window);
            }
            if (window.requests >= limit) {
                return remaining(window, now);
            }
            window.requests++;
            return 0;
        }

        private long remaining(Window window, long now) {
            return windowNanos - (now - window.startedAt);
        }
    }

    private static final class Window {
        private final long startedAt;
        private int requests;

        private Window(long startedAt) {
            this.startedAt = startedAt;
        }
    }

}
