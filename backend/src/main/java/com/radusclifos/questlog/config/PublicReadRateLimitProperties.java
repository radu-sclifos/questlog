package com.radusclifos.questlog.config;

import jakarta.validation.constraints.Positive;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;
import org.springframework.validation.annotation.Validated;

@Validated
@ConfigurationProperties("questlog.public-read-rate-limit")
public record PublicReadRateLimitProperties(
        @DefaultValue("60") @Positive int windowSeconds,
        @DefaultValue("10000") @Positive int maxClientsPerOperation,
        @DefaultValue("40") @Positive int libraryRequests,
        @DefaultValue("20") @Positive int profileRequests,
        @DefaultValue("60") @Positive int avatarRequests,
        @DefaultValue("30") @Positive int csrfRequests,
        String trustedProxyAddress
) {
}
