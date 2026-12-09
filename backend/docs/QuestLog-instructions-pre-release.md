# QuestLog - pre-release instructions

A friend can open a library or profile without an account. Library notes are public and can be copied or shared. Global search and catalog detail pages require a QuestLog login.

Steps 1, 2, and 3.1–3.3 are implemented and covered by targeted automated
tests. The Cloudflare login rule, full release checks, and deployment are
pending. See steps 3.4–5.

## 1. Backend access

| Access | Pages and APIs |
| --- | --- |
| Public | `/list/:username`, `/user/:username`, `POST /api/entries/search`, `GET /api/users/{username}/profile`, and `GET /api/users/{username}/avatar`. |
| Available to guests | `/login`, `GET /api/auth/csrf`, and `POST /api/auth/login`. |
| Active authenticated user | `/game/:id`, `/company/:id`, all `/api/games/**` and `/api/companies/**` APIs, `GET /api/users/suggestions`, and `GET /api/users/{username}`. |
| Authenticated session | `POST /api/auth/logout`. |
| Owner | Manage your own profile, avatar, and favorites through `/api/me` and its subpaths. Create your own entries and read, edit, or delete individual entries through the personal API. The server determines ownership from the session. |

`SecurityConfig.java` protects all APIs by default and grants guest access by
HTTP method and path. Matchers omit the `/api` context path. Spring sessions
and CSRF protection cover login, logout, writes, and `POST /api/games/search`.
The only explicit CSRF exemption is the read-only `POST /api/entries/search`.
A protected request that reaches the account check after an account is disabled
invalidates the session and returns `401`. Personal entry operations on another
user's entry return `404`. [Spring Security](https://docs.spring.io/spring-security/reference/servlet/configuration/java.html)

## 2. Angular

1. Guests can use library filters, expandable cards, pagination, and public
   profile and library links. Angular omits global search and its mobile toggle.
   The startup `401` from `GET /api/me` leaves guests on the public page.
2. The route guard sends guests who open a game or company detail page to login.
   After login, Angular accepts valid internal library, profile, game, and
   company detail destinations via `returnUrl`. The signed-in user's library
   is the fallback.
3. Angular tests simulate login and verify game and user suggestions in global
   search and game selection in both the entry and favorites editors.

## 3. Protect the mini PC from repeated requests

### 3.1 Public reads

The Spring filter counts requests by client IP and operation before any
library, profile, or avatar query, including avatar ETag checks. A separate
quota applies before CSRF token issuance, which can create a session. Browsing
different usernames uses the same quota for a given IP and operation.

Configure the limiter under `questlog.public-read-rate-limit`. Each window
starts with the first request and lasts 60 seconds by default (`window-seconds`).

| Operation | Property | Default requests per IP per window |
| --- | --- | ---: |
| Library search | `library-requests` | 40 |
| Public profile | `profile-requests` | 20 |
| Avatar | `avatar-requests` | 60 |
| CSRF token | `csrf-requests` | 30 |

The counters expire and are kept in memory. At the default capacity of 10,000
tracked clients per operation (`max-clients-per-operation`), new clients receive
`429` until the oldest window expires. Already tracked clients retain their
quotas. A throttled response includes `Retry-After` in seconds. Angular shows
the wait in a toast for HttpClient requests. Avatar images use the existing
initials fallback.

### 3.2 Client IP

Spring uses the connection's IP by default and ignores forwarded IP headers
from direct clients. With a trusted proxy configured, it accepts a single
valid `CF-Connecting-IP` value only from that proxy's address. A missing,
duplicate, or invalid header uses the connection's IP. [Cloudflare visitor IP](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip)

Leave `QUESTLOG_TRUSTED_PROXY_ADDRESS` unset in local development. At deployment,
set it to the exact IPv4 or IPv6 address Spring sees for the immediate reverse
proxy connection (`questlog.public-read-rate-limit.trusted-proxy-address`).
Configure the reverse proxy's API listener to accept traffic only from
`cloudflared` and pass through its `CF-Connecting-IP` value. Restrict
access to Spring so other clients cannot connect from the trusted proxy address.
Keep `server.request.header.forwarded.strategy=none` so the limiter checks the socket peer.

### 3.3 Queries

Public library search accepts filters on
`game.name`, `game.id`, `status`, `score`, `notes`, `playtime`, and `ownership`,
and sorts on `status`, `game.name`, `score`, and `playtime`. The shared builder
validates operators and values. `EntryService` checks the allowed fields before
looking up the username and adding the internal `user.id` filter. Unsupported
criteria return `400`. The builder allows 1–100 results per page, up to 5
sorts, and up to 20 filters including `user.id`, which leaves 19 client
filters for library search. The authenticated *Your journey* section uses
`game.id` with `pageSize = 1`.

### 3.4 Login rate limiting

At deployment, dedicate the Cloudflare Free rate-limiting rule to the exact
path `/api/auth/login`. Cloudflare counts matching requests per IP, including
successful attempts. Confirm the plan options in the dashboard and tune the
threshold. The published Free limits are one rule, a 10-second counting
window, and a 10-second block. Per-account throttling in Spring remains
optional. [Cloudflare limits by plan](https://developers.cloudflare.com/waf/rate-limiting-rules/#availability)

## 4. Verify before going public

The automated tests cover API access with the actual `SecurityFilterChain`,
including guest `401` responses with valid CSRF on protected POSTs and
authenticated `403` responses when the token is missing. They also cover
disabled-account session revocation, entry ownership, unsupported criteria
(`400`), and rate-limit recovery and isolation. The proxy tests simulate
requests with distinct client IPs. Angular tests simulate API responses.

Run the remaining release checks against the release candidate:

- Run the full Maven suite with PostgreSQL available through Testcontainers,
  the Angular test suite, and the Angular production build.
- On desktop and mobile, open and reload a library and profile in a private
  window. Check notes, avatars, filters, and pagination, and confirm that
  the app makes no suggestion requests as a guest.
- From a guest session, open game and company detail links and confirm that
  signing in returns to the original page. With the running backend, try
  global game and user search and game search in both editors.
- Use two accounts to open the same public library and confirm that personal
  operations on another user's entry return `404`.
- Exercise the configured limits on the running app. Confirm `429`,
  `Retry-After`, the Angular toast, and recovery after the wait. On the deployed
  tunnel, repeat from two external networks to check that quotas are independent.

## 5. Publishing and the future admin panel

**Enable the login rule before enabling the public tunnel route.** Serve Angular and `/api` on the same domain. Use the `index.html` fallback only for Angular routes and preserve the API prefix and HTTP responses. Keep Spring and PostgreSQL on loopback or an internal container network, block direct inbound Internet traffic at the firewall, and keep a restorable database backup on another device.

Run the production override under the `questlog` rootless Docker account, from
the existing Compose project directory. Verify that `172.30.54.0/28` and
`172.30.55.0/29` are available on the host. Nginx listens only on the tunnel
network and accepts only `cloudflared`. On its separate app network it connects
to Spring from the static address configured as the trusted proxy. The override
removes the web port mapping and enables secure session cookies.

Validate the merged file and start the application services:

```bash
docker compose -f compose.yaml -f compose.cloudflare.yaml --profile tunnel config --quiet
docker compose -f compose.yaml -f compose.cloudflare.yaml up --build --wait web
```

If the existing app network was created with different IPAM settings, stop the
same Compose project with `docker compose down` before starting the override.
Keep its named PostgreSQL volume. Once the login rule is ready, add
`CLOUDFLARED_TUNNEL_TOKEN` to the server's private `.env`, configure the public
hostname with service URL `http://web:8080`, and start the connector:

```bash
docker compose -f compose.yaml -f compose.cloudflare.yaml --profile tunnel up -d cloudflared
```

On the HTTPS domain, verify login, logout, and the `Secure`, `HttpOnly`, and
`SameSite=Lax` session cookie attributes. For the first release, limit CDN
caching to static assets. Run the tunnel checks in step 4 and open shared
library and profile links from both networks. [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/)

**Cloudflare Access is deferred until the admin panel is built.** Route the panel and its APIs exclusively through Access and verify administrative permissions in Spring. [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/)
