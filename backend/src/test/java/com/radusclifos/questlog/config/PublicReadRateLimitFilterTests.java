package com.radusclifos.questlog.config;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;

import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.IntStream;

import static org.junit.jupiter.api.Assertions.assertEquals;

class PublicReadRateLimitFilterTests {

    private final AtomicLong time = new AtomicLong();
    private final PublicReadRateLimitFilter filter = new PublicReadRateLimitFilter(
            new PublicReadRateLimitProperties(10, 1, 1, 1, 1, 1, null),
            PathPatternRequestMatcher.withDefaults().matcher(HttpMethod.POST, "/entries/search"), time::get);

    @Test
    void resetsExpiredCountersWithoutExtendingTheWindowOnRejection() throws Exception {
        assertEquals(200, request("POST", "/entries/search", "192.0.2.1").getStatus());
        time.set(TimeUnit.MILLISECONDS.toNanos(8500));
        var response = request("POST", "/entries/search", "192.0.2.1");
        assertEquals(429, response.getStatus());
        assertEquals("2", response.getHeader("Retry-After"));

        time.set(TimeUnit.SECONDS.toNanos(10));
        assertEquals(200, request("POST", "/entries/search", "192.0.2.1").getStatus());
    }

    @Test
    void boundsTrackedClientsWithoutEvictingLiveCounters() throws Exception {
        assertEquals(200, request("GET", "/users/alice/avatar", "192.0.2.1").getStatus());
        assertEquals(429, request("GET", "/users/alice/avatar", "192.0.2.2").getStatus());
        assertEquals(429, request("HEAD", "/users/bob/avatar", "192.0.2.1").getStatus());
        assertEquals(200, request("GET", "/users/alice/profile", "192.0.2.2").getStatus());

        time.set(TimeUnit.SECONDS.toNanos(10));
        assertEquals(200, request("GET", "/users/alice/avatar", "192.0.2.2").getStatus());
    }

    @Test
    void concurrentRequestsForOneClientShareTheSameQuota() throws Exception {
        Callable<Integer> read = () -> request("GET", "/users/alice/profile", "192.0.2.1").getStatus();
        var requests = IntStream.range(0, 16).mapToObj(ignored -> read).toList();
        try (var executor = Executors.newFixedThreadPool(4)) {
            var results = executor.invokeAll(requests);
            int allowed = 0;
            for (var result : results) {
                if (result.get() == 200) {
                    allowed++;
                } else {
                    assertEquals(429, result.get());
                }
            }
            assertEquals(1, allowed);
        }
    }

    private MockHttpServletResponse request(String method, String path, String ip) throws Exception {
        var request = new MockHttpServletRequest(method, "/api" + path);
        request.setContextPath("/api");
        request.setRemoteAddr(ip);
        var response = new MockHttpServletResponse();
        filter.doFilter(request, response, new MockFilterChain());
        return response;
    }
}
