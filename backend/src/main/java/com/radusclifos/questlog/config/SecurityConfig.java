package com.radusclifos.questlog.config;

import com.radusclifos.questlog.user.User;
import com.radusclifos.questlog.user.repository.UserRepository;
import jakarta.servlet.DispatcherType;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AuthenticationTrustResolverImpl;
import org.springframework.security.authentication.DisabledException;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.RequestCacheConfigurer;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.security.web.util.matcher.OrRequestMatcher;
import org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher;

@Configuration
@EnableConfigurationProperties(PublicReadRateLimitProperties.class)
public class SecurityConfig {

    @Bean
    @Order(1)
    SecurityFilterChain managementSecurity(HttpSecurity http, Environment environment) throws Exception {
        return http.securityMatcher(request -> request.getLocalPort() ==
                        environment.getProperty("local.management.port", Integer.class, -1))
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(HttpMethod.GET, "/actuator/health").permitAll()
                        .anyRequest().denyAll())
                .requestCache(RequestCacheConfigurer::disable)
                .build();
    }

    @Bean
    PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    UserDetailsService userDetailsService(UserRepository users) {
        return username -> users.findByUsername(username).map(user ->
                        org.springframework.security.core.userdetails.User.withUsername(user.getUsername())
                                .password(user.getPasswordHash()).roles("USER").disabled(!user.isEnabled()).build())
                .orElseThrow(() -> new UsernameNotFoundException("Invalid credentials"));
    }

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http, UserRepository users,
                                            PublicReadRateLimitProperties rateLimits) throws Exception {
        var paths = PathPatternRequestMatcher.withDefaults();
        var publicEntrySearch = new OrRequestMatcher(
                paths.matcher(HttpMethod.POST, "/entries/search"),
                paths.matcher(HttpMethod.GET, "/entries/library/platforms"),
                paths.matcher(HttpMethod.POST, "/entries/library/search"),
                paths.matcher(HttpMethod.POST, "/entries/library/{parentId}/add-ons"));
        var logout = paths.matcher(HttpMethod.POST, "/auth/logout");
        var trustResolver = new AuthenticationTrustResolverImpl();

        http.addFilterBefore(new PublicReadRateLimitFilter(rateLimits, publicEntrySearch, System::nanoTime), CsrfFilter.class)
                .authorizeHttpRequests(a -> a
                        .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                        .requestMatchers(HttpMethod.GET, "/auth/csrf", "/users/*/profile", "/users/*/avatar").permitAll()
                        .requestMatchers(HttpMethod.POST, "/auth/login").permitAll()
                        .requestMatchers(publicEntrySearch).permitAll()
                        .anyRequest().access((authentication, context) -> {
                            var current = authentication.get();
                            if (!trustResolver.isAuthenticated(current)) {
                                return new AuthorizationDecision(false);
                            }
                            if (users.findByUsername(current.getName()).filter(User::isEnabled).isEmpty()) {
                                var session = context.getRequest().getSession(false);
                                if (session != null) {
                                    try {
                                        session.invalidate();
                                    } catch (IllegalStateException ignored) {
                                        // A concurrent request already invalidated the session
                                    }
                                }
                                throw new DisabledException("Account is unavailable");
                            }
                            return new AuthorizationDecision(true);
                        }))
                // These read-only POST requests can be called without a CSRF token
                .csrf(csrf -> csrf.ignoringRequestMatchers(publicEntrySearch))
                .exceptionHandling(e -> e.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
                .requestCache(RequestCacheConfigurer::disable)
                .formLogin(f -> f.loginProcessingUrl("/auth/login")
                        .successHandler((req, res, auth) -> res.setStatus(204))
                        .failureHandler((req, res, err) -> res.setStatus(401)))
                .logout(l -> l.logoutRequestMatcher(request -> logout.matches(request)
                                && trustResolver.isAuthenticated(SecurityContextHolder.getContext().getAuthentication()))
                        .logoutSuccessHandler((req, res, auth) -> res.setStatus(204)));
        return http.build();
    }

}
