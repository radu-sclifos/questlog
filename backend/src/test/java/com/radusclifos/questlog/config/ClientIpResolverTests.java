package com.radusclifos.questlog.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.web.MockHttpServletRequest;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

class ClientIpResolverTests {

    private static final String TRUSTED_PROXY = "192.0.2.10";
    private static final String HEADER = "CF-Connecting-IP";

    @Test
    void directModeIgnoresForwardedHeaders() {
        var request = new MockHttpServletRequest();
        request.setRemoteAddr(TRUSTED_PROXY);
        request.addHeader(HEADER, "198.51.100.1");
        request.addHeader("X-Forwarded-For", "198.51.100.2");
        assertEquals(TRUSTED_PROXY, new ClientIpResolver("").resolve(request));
    }

    @Test
    void comparesAndNormalizesIpAddressesByValue() {
        var resolver = new ClientIpResolver("2001:db8::10");
        var request = new MockHttpServletRequest();
        request.setRemoteAddr("2001:0DB8:0:0:0:0:0:10");
        request.addHeader(HEADER, "2001:DB8::1");
        assertEquals("2001:db8:0:0:0:0:0:1", resolver.resolve(request));

        var mapped = new MockHttpServletRequest();
        mapped.setRemoteAddr(TRUSTED_PROXY);
        mapped.addHeader(HEADER, "::ffff:198.51.100.1");
        assertEquals("198.51.100.1", new ClientIpResolver(TRUSTED_PROXY).resolve(mapped));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "example.com", "198.51.100.1:443", "198.51.100.1, 198.51.100.2",
            "fe80::1%1", "[2001:db8::1]"})
    void invalidHeaderFallsBackToTheProxyAddress(String header) {
        var request = new MockHttpServletRequest();
        request.setRemoteAddr(TRUSTED_PROXY);
        request.addHeader(HEADER, header);
        assertEquals(TRUSTED_PROXY, new ClientIpResolver(TRUSTED_PROXY).resolve(request));
    }

    @Test
    void missingOrRepeatedHeaderFallsBackToTheProxyAddress() {
        var resolver = new ClientIpResolver(TRUSTED_PROXY);
        var request = new MockHttpServletRequest();
        request.setRemoteAddr(TRUSTED_PROXY);
        assertEquals(TRUSTED_PROXY, resolver.resolve(request));

        request.addHeader(HEADER, "198.51.100.1");
        request.addHeader(HEADER, "198.51.100.2");
        assertEquals(TRUSTED_PROXY, resolver.resolve(request));
    }

    @Test
    void rejectsAnInvalidProxyConfigurationAtStartup() {
        assertThrows(IllegalArgumentException.class, () -> new ClientIpResolver("proxy.example.com"));
    }
}
