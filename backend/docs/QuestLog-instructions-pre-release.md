# QuestLog - pre-release instructions

A friend must be able to open a library or profile without an account. Notes are part of the public library, and anyone who receives the link can copy or share them. Global search and full catalog detail pages require a QuestLog login.

## 1. Define backend access

| Access | Pages and APIs |
| --- | --- |
| Public | `/list/:username`, `/user/:username`, `POST /api/entries/search`, `GET /api/users/{username}/profile`, and `GET /api/users/{username}/avatar`. |
| Available to guests | `/login`, `GET /api/auth/csrf`, and `POST /api/auth/login`. |
| Active authenticated user | `/game/:id`, `/company/:id`, all `/api/games/**` and `/api/companies/**` APIs, `GET /api/users/suggestions`, and `GET /api/users/{username}`. |
| Owner | Manage your own profile, avatar, and favorites through `/api/me` and its subpaths. Create your own entries and read, edit, or delete individual entries through the personal API. The server determines ownership from the session. |

In `SecurityConfig.java`, the current `securityMatcher` leaves games and companies outside the security chain. Cover **all APIs by default** and declare exceptions by HTTP method and path. Omit the `/api` context path from matchers. Keep Spring sessions and CSRF protection for login, logout, writes, and `POST /api/games/search`. The CSRF exception applies only to the read-only `POST /api/entries/search` endpoint. [Spring Security](https://docs.spring.io/spring-security/reference/servlet/configuration/java.html)

## 2. Update Angular

- For guests, omit the global search component and its mobile toggle from rendering. Keep library filters, expandable cards, pagination, and links to profiles or libraries. The initial `401` from `GET /api/me` must allow users to continue browsing as guests.
- Apply the route guard to game and company detail pages. The login flow currently accepts only library and profile routes as `returnUrl` destinations. Add valid internal detail routes and use the user's own library as the fallback.
- After login, verify global search, suggestions, and game search in the entry and favorites editors.

## 3. Protect the mini PC from repeated requests

**Public reads.** Enforce per-client limits in the backend before running library, profile, or avatar queries. Profile requests calculate statistics, and avatar requests also query the database to check the ETag. Count requests by operation type regardless of the username being viewed. Give `GET /api/auth/csrf` a separate quota that accommodates login and editor requests, since issuing a token can create a session. Use configurable thresholds and counters that expire and have a bounded storage size. Return `429` with `Retry-After` and show a message in Angular asking the user to wait.

Configure the limiter under `questlog.public-read-rate-limit`. The default window
is 60 seconds (`window-seconds`). Per-client limits are 30 `library-requests`, 20
`profile-requests`, 60 `avatar-requests`, and 30 `csrf-requests`. User search
can display multiple avatars at once, and login, logout, and writes request
a fresh CSRF token.
`max-clients-per-operation` defaults to 10000. At capacity, new clients receive
`429` for that operation until the oldest window expires. Requests from already
tracked clients retain their own quotas. Angular displays a warning for API
requests made with HttpClient. Avatar images use the existing initials fallback.

**Client IP.** In local development, use the connection's IP address. In production, accept `CF-Connecting-IP` only along the trusted path from `cloudflared` through the reverse proxy to Spring. Ignore headers supplied by direct clients. [Cloudflare · Visitor IP](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip)

Leave `QUESTLOG_TRUSTED_PROXY_ADDRESS` unset in local development. At deployment,
set it to the exact IPv4 or IPv6 address Spring sees for the immediate reverse
proxy connection (`questlog.public-read-rate-limit.trusted-proxy-address`).
Configure the reverse proxy's API listener to accept traffic only from
`cloudflared` and pass through its `CF-Connecting-IP` value. Restrict
access to Spring so other clients cannot connect from the trusted proxy address.
Keep `server.forward-headers-strategy=none` so the limiter checks the socket
peer. A missing, duplicate, or invalid Cloudflare header uses the peer's quota.
Once the tunnel is running, confirm independent quotas from two external networks.

**Queries.** The JPA builder already limits pages to 1–100 results, the total number of filters to 20, and sort criteria to 5. Define the fields, operators, and sort criteria allowed in public search. Validate client criteria before `EntryService` adds the internal `user.id` constraint for the requested username. Preserve the criteria used by the UI and those already covered by tests, including notes, playtime, and ownership. The authenticated *Your journey* section uses the same endpoint with `game.id` and `pageSize = 1`. Update the validation message to reflect the actual minimum of 1.

**Login.** At deployment, dedicate the single Cloudflare Free rate-limiting rule to the exact path `/api/auth/login`. The plan counts all requests to that path per IP, including successful requests, with a 10-second window and a 10-second block. Check the options available at deployment and tune the threshold. Per-account throttling in Spring is an optional additional safeguard against repeated failures from different networks. [Cloudflare · Limits by plan](https://developers.cloudflare.com/waf/rate-limiting-rules/#availability)

## 4. Verify before going public

1. In a private browsing window, open and reload a library and a profile on desktop and mobile. Verify notes, avatars, and filters, and confirm that the app makes no suggestion requests. Verify that signing in returns the user to the requested detail page.
2. Test the APIs with the actual `SecurityFilterChain`. A guest's GET request to a protected endpoint must return `401`. For a protected POST, test both a guest request **with a valid CSRF token** (`401`) and an active session without a CSRF token (`403`). Update tests that currently expect anonymous users to receive suggestions.
3. Two accounts can read the same public library. Personal operations on another user's entry must return `404`. Verify that disabling an account with an open session revokes access to the catalog and suggestions as well.
4. Test unsupported criteria (`400`), exceeding the rate limit (`429`), resuming after the wait, and independent counters for different clients. Run the Maven tests, the Angular tests, and the production build. Update the guides that describe the catalog as public.

## 5. Publishing and the future admin panel

**Enable the login rule before enabling the public tunnel route.** Serve Angular and `/api` on the same domain. Use the `index.html` fallback only for Angular routes and preserve the API prefix and HTTP responses. Keep Spring and PostgreSQL on loopback or an internal container network, block direct inbound Internet traffic at the firewall, and keep a restorable database backup on another device.

On the HTTPS domain, verify login, logout, and the `Secure`, `HttpOnly`, and `SameSite=Lax` session cookie attributes. For the first release, limit CDN caching to static assets. Test shared links from two external networks and verify that the tunnel lets the application distinguish the clients. [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/concepts/)

**Cloudflare Access is deferred until the admin panel is built.** Route the panel and its APIs exclusively through Access and verify administrative permissions in Spring. [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/)
