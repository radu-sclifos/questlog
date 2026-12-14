# QuestLog — agent guide

Reviewed on November 6, 2026. Source code and configuration remain the source of
truth; update these guides when contracts or conventions change.

## Orientation

- `frontend/`: Angular application. Read [frontend/AGENTS.md](frontend/AGENTS.md)
  before working in this area.
- `backend/`: Spring Boot application with REST APIs, persistence, and IGDB batch jobs.
  Read [backend/AGENTS.md](backend/AGENTS.md) before working in this area.
- Backend technical documentation lives in `backend/docs/`, linked from the backend guide.
- The README presents the project; agent guides explain how to work on it.

## Hosted deployment

- When changing networking, check [Compose](compose.yaml), its [Cloudflare
  override](compose.cloudflare.yaml), and [NGINX](frontend/nginx-cloudflare.conf)
  together. Keep the hosted stack accessible only through the tunnel, with
  no published ports. Match the NGINX allowlist to the tunnel connector address
  and Spring's trusted proxy to the NGINX address on the app network.
- Serve Angular and `/api` on the same origin. Preserve API responses outside
  the SPA fallback, secure session cookies, and the PostgreSQL data volume.
  Check edge login throttling separately when changing the login route.

## Shared rules

- Keep changes within the requested scope and preserve existing work.
- Changes to DTOs, enums, and APIs also require checking frontend contracts.
- Never include credentials, tokens, or sensitive data in source code, logs, or documentation.
- For documentation-only changes, check diffs, paths, and consistency with the code;
  no build is required. For code changes, run the relevant checks described in the
  area guide and report any actual verification limits.
- Prefer checks that run without Docker. Use Docker, including through
  Testcontainers, only on explicit user request or when needed to verify a
  significant change. Notify the user beforehand in the latter case.
- Keep these guides concise: conventions, invariants, and links. Put detailed
  explanations in technical documentation without duplicating them here.
