<h1 align="center">
  <a href="https://myquestlog.app/"><img src="branding/logo/questlog-logo.svg" width="320" alt="QuestLog"></a>
</h1>

<p align="center"><strong>Your games, your progress, your story.</strong></p>

<p align="center">
  <a href="https://myquestlog.app/"><img src="https://img.shields.io/badge/Status-Live-16844a?style=flat-square" alt="Status: Live"></a>
  <a href="#account-access"><img src="https://img.shields.io/badge/Access-By%20request-7950c7?style=flat-square" alt="Access: By request"></a>
  <img src="https://img.shields.io/badge/Version-0.9-087eae?style=flat-square" alt="Version: 0.9">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-PolyForm%20Noncommercial-475569?style=flat-square" alt="License: PolyForm Noncommercial"></a>
  <br>
  <img src="https://img.shields.io/badge/Angular-22-c30052?style=flat-square&amp;logo=angular&amp;logoColor=white" alt="Angular 22">
  <img src="https://img.shields.io/badge/Spring%20Boot-4-397a23?style=flat-square&amp;logo=springboot&amp;logoColor=white" alt="Spring Boot 4">
  <img src="https://img.shields.io/badge/Java-25-b45309?style=flat-square&amp;logo=openjdk&amp;logoColor=white" alt="Java 25">
</p>

<p align="center"><strong><a href="https://myquestlog.app/">Open QuestLog ↗</a></strong> · <a href="#account-access">Request an account</a> · <a href="#getting-started">Run locally</a></p>

QuestLog helps you keep track of the games you own, what you're playing, and where you left off. Record your progress, rate finished games, and share your library and favorite titles through a public profile.

## Account access

QuestLog is live at [myquestlog.app](https://myquestlog.app/). To request an account, contact [Radu Sclifos](https://github.com/radu-sclifos) directly. The owner creates each account manually. **Public registration will remain closed.**

Anyone with a link can view a profile or browse a library, **including its notes**, without signing in. You need an account to search for games and users, open game and company pages, or manage your own library and profile.

## Features

- **Game catalog.** Search by title, explore related games, and follow studio credits to see which games a company developed or published.
- **Personal library.** Search, filter, and sort your collection. Scroll to load more games and expand a title to see its DLC and expansions.
- **Progress tracking.** Record status, playtime, platform, ownership, achievements, and an optional rating from 0 to 10. Add notes with bold, italics, and strikethrough.
- **Public profiles.** Customize your avatar and bio, pick favorite games, and share what you're playing alongside your library statistics.
- **Account settings.** Edit your profile and change your password. Only the owner can modify a profile or library.

## Technology stack

| Area | Technologies |
| --- | --- |
| Frontend | Angular 22.3, TypeScript, RxJS, Reactive Forms |
| UI | Tailwind CSS 4, daisyUI 5, SCSS |
| Backend | Java 25, Spring Boot 4.2.0, Spring Web MVC, MapStruct, Lombok |
| Authentication | Spring Security, server-side sessions, CSRF protection |
| Catalog integration | IGDB API, Twitch app authentication, Spring Batch |
| Persistence | PostgreSQL, Spring Data JPA, Flyway |
| Testing | Vitest, jsdom, JUnit, Testcontainers, JaCoCo |
| Build and deployment | Angular CLI, npm, Maven Wrapper, GitHub Actions, Docker Compose, NGINX |

See the [frontend manifest](frontend/package.json), [npm lockfile](frontend/package-lock.json), and [Maven configuration](backend/pom.xml) for dependency versions.

## Technical highlights

```mermaid
flowchart LR
    UI["Angular app"] -->|REST via NGINX| API
    subgraph Backend["Spring Boot"]
        API["Spring MVC"]
        Batch["Spring Batch"]
    end
    API --> DB[("PostgreSQL")]
    Batch -->|Imports and updates| DB
    Batch -->|Fetches metadata| IGDB["IGDB API"]
    UI -->|Loads covers| CDN["IGDB CDN"]
```

- **Local game catalog.** Searches and game pages read metadata from PostgreSQL. After the initial import, Spring Batch fetches changes since the last successful run. The API and batch jobs share one deployment and its runtime resources. See [catalog synchronization](backend/docs/CATALOG_IMPORT.md).
- **Shared games, individual progress.** Each entry references a shared game record. The backend prevents duplicate entries within a library and checks that the selected platform belongs to the game.
- **Responsive browsing.** RxJS cancels outdated searches as you type. The backend filters and sorts library entries, and the frontend loads groups of games as you scroll. It can defer loading add-ons until you expand a game.
- **Avatar storage.** The backend normalizes uploads to 256 × 256 PNGs and stores them in PostgreSQL. This keeps avatars in the database backup at the cost of extra storage. Revision identifiers refresh cached images after edits.

## Getting started

To run your own instance, start Docker with Linux containers and Docker Compose. From the repository root, copy [`.env.example`](.env.example) to `.env` and set `POSTGRES_PASSWORD` to a generated password.

```sh
docker compose up --build --wait
```

Open [localhost:8080](http://localhost:8080/) or use the port configured in `QUESTLOG_PORT`. Docker Compose starts NGINX, Spring Boot, and PostgreSQL. Flyway creates the schema on first startup.

**Local accounts.** A fresh database has no default login. Create a local record in the `users` table with a unique `username`, a `display_name`, and a BCrypt `password_hash`. Accounts on myquestlog.app are separate from your local instance.

**Optional catalog import.** The catalog starts empty. To populate it, follow the [IGDB authentication guide](backend/docs/IGDB_AUTHENTICATION.md), set `IGDB_CLIENT_ID` and `IGDB_CLIENT_SECRET` in `.env`, and enable both `IGDB_ENABLED=true` and `CATALOG_IMPORT_ON_STARTUP=true`. Run the Compose command again to apply the changes. The first import can take a while.

For weekly updates, set `CATALOG_IMPORT_SCHEDULED=true`. The default schedule is Monday at 03:00 in `Europe/Rome`.

## Testing & CI

| Suite | Working directory | Command |
| --- | --- | --- |
| [Frontend](frontend/docs/TESTING.md) | `frontend/` | `npm ci` followed by `npm test -- --watch=false` |
| [Backend](backend/docs/TESTING.md) | `backend/` | `./mvnw test` or `.\mvnw.cmd test` on Windows |

The frontend uses Vitest with jsdom. The backend combines isolated tests with PostgreSQL integration tests using Testcontainers and the production Flyway migrations. The full backend suite requires Java 25 and Docker. It runs without a separate database or IGDB credentials.

On pull requests to `main`, GitHub Actions runs the [frontend tests and production build](.github/workflows/frontend-ci.yml) and [tests and packages the backend](.github/workflows/backend-ci.yml).

## Project status

QuestLog is live and actively maintained. Feedback from people using the hosted instance guides improvements to library management, performance, and reliability.

## Repository structure

```text
questlog/
├── .github/workflows/       # Frontend and backend CI
├── backend/
│   ├── docs/                # Catalog, IGDB, and testing guides
│   ├── src/main/java/       # REST API, security, and batch jobs
│   ├── src/main/resources/  # Configuration and Flyway migrations
│   ├── src/test/java/       # Unit and integration tests
│   └── pom.xml
├── branding/                # Logo and icon assets
├── frontend/
│   ├── docs/                # Frontend testing guide
│   ├── public/              # Static assets
│   ├── src/app/features/    # Auth, companies, library, games, and profiles
│   ├── src/app/shared/      # Navigation, search, and shared UI
│   └── package.json
├── .env.example             # Local configuration template
├── compose.yaml             # Local deployment
└── compose.cloudflare.yaml  # Cloudflare Tunnel override
```

## Author

[Radu Sclifos](https://github.com/radu-sclifos) created and maintains QuestLog as a personal portfolio project.

## License

This project is licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE).

You may download, run, study, and modify the project for personal, noncommercial purposes. Noncommercial redistribution and public forks are also permitted under the license. When sharing the project or a modified version, include the license text or its URL and preserve the required copyright notice identifying the original author. Please clearly identify your own modifications and do not present the original project as your own work.

Commercial use, including selling the software or offering it as a paid service, is not permitted under this license. The license also expressly permits the uses described in its Personal Uses and Noncommercial Organizations sections.

Third-party dependencies and assets remain subject to their respective licenses.
