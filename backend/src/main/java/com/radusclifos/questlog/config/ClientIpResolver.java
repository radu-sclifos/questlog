package com.radusclifos.questlog.config;

import jakarta.servlet.http.HttpServletRequest;

import java.net.InetAddress;

final class ClientIpResolver {

    private static final String CLOUDFLARE_CLIENT_IP = "CF-Connecting-IP";

    private final InetAddress trustedProxy;

    ClientIpResolver(String trustedProxyAddress) {
        if (trustedProxyAddress == null || trustedProxyAddress.isBlank()) {
            trustedProxy = null;
        } else {
            trustedProxy = parseAddress(trustedProxyAddress.strip());
            if (trustedProxy == null) {
                throw new IllegalArgumentException(
                        "questlog.public-read-rate-limit.trusted-proxy-address must be an IPv4 or IPv6 address");
            }
        }
    }

    String resolve(HttpServletRequest request) {
        String remoteAddress = request.getRemoteAddr();
        var peer = parseAddress(remoteAddress);
        if (trustedProxy != null && trustedProxy.equals(peer)) {
            var values = request.getHeaders(CLOUDFLARE_CLIENT_IP);
            if (values.hasMoreElements()) {
                var visitor = parseAddress(values.nextElement().strip());
                if (visitor != null && !values.hasMoreElements()) {
                    return visitor.getHostAddress();
                }
            }
        }
        return peer == null ? remoteAddress : peer.getHostAddress();
    }

    private static InetAddress parseAddress(String value) {
        // Accept a bare address. URI brackets, scope identifiers and lists are never used as quota keys.
        if (value.length() > 45 || value.indexOf('[') >= 0 || value.indexOf('%') >= 0 || value.indexOf(',') >= 0) {
            return null;
        }
        try {
            return InetAddress.ofLiteral(value);
        } catch (IllegalArgumentException ignored) {
            return null;
        }
    }
}
