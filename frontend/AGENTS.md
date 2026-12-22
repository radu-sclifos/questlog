# QuestLog frontend — agent guide

Updated on November 8, 2026. Applies to `frontend/`.
Use this map to locate relevant files and read only what the task requires.
Source code remains the source of truth: update these notes when architecture or
conventions change, without turning them into an activity log.

## Explicit user preferences

- Prefer daisyUI components and classes when available for UI elements.
- Avoid ARIA attributes (`aria-*`, including `[attr.aria-*]` bindings).
- The user understands the importance of accessibility but does not intend to
  implement dedicated screen-reader support in this project. Do not add such
  changes, including roles intended for screen readers.
- Existing ARIA attributes and `role="alert"` attributes were removed from templates
  at the user's request. Do not reintroduce them in future changes.

## Stack and observed conventions

- Angular 22.3, TypeScript 6.0, RxJS 7.8; standalone components, no NgModules.
- Component filenames omit the `.component` suffix: `entry-card.ts/.html/.scss`.
- Dependency injection with `inject()`; local state with `signal()` and derived
  state with `computed()`; communication with `input()` / `output()`, references with `viewChild()`.
- Templates use `@if` / `@for` with `track`; forms use Reactive Forms.
- RxJS handles HTTP and event streams; use `takeUntilDestroyed()` for persistent
  subscriptions and `finalize()` to reset loading states.
- Tailwind CSS 4 + daisyUI 5; the `night` theme is configured in `src/tailwind.css`.
  Use existing semantic classes and colors; use local SCSS for custom layouts.
- UI text is in English. Static assets live in `public/`, branding in
  `public/images/branding/`. Entries receive game data (id, name, coverImageId) from the local IGDB catalog.

## Quick map (paths relative to frontend/)

| Area | File / directory | Responsibility |
| --- | --- | --- |
| Bootstrap | `src/app/app.config.ts` | Router, HTTP/interceptor, session initialization |
| Shell | `src/app/app.html` | Main container, router outlet, global toasts |
| Global navbar | `src/app/shared/navbar/` | Sticky top bar except on login; session menu with profile, library, settings, and logout |
| Navbar search | `src/app/shared/navbar/components/navbar-search/` | Signed-in users only. Games/Users, minimum 3 characters, 300 ms debounce, up to 6 results with images; `/api/games/suggestions` and `/api/users/suggestions?name=...&limit=6`; second row below 768 px |
| Routes | `src/app/app.routes.ts` | `/login`, `/list/:username`, `/game/:id`, `/company/:id`, `/user/:username`, `/settings/profile`, home redirect |
| Authentication | `src/app/features/auth/` | Login, session service, interceptor, guards |
| Library | `src/app/features/entry/pages/entry-list/` | Search, infinite scroll, UI permissions, refresh after CRUD |
| Entry components | `src/app/features/entry/components/` | Filter header, expandable cards, editor/delete dialogs, status badge |
| Entry API | `src/app/features/entry/services/entry.service.ts` | Search and CRUD |
| Shared game suggestions | `src/app/features/games/services/game.service.ts`, `src/app/features/games/components/game-search-result/` | `searchSuggestions` manages threshold, debounce, and states; cover/title/year row shared by navbar (6 results) and editor (5) |
| Entry models | `src/app/features/entry/models/` | DTOs, enums, labels, and result pages |
| Profile | `src/app/features/profile/pages/profile/` | Public page, statistics, currently playing games, and favorites |
| Profile settings | `src/app/features/profile/pages/profile-settings/` | Signed-in user's settings, General by default, Preferences at `?section=preferences`, Security at `?section=security` |
| Profile components | `src/app/features/profile/components/` | Inline profile editor and favorites editor dialog |
| Profile API | `src/app/features/profile/services/profile.service.ts` | Profile reads, avatar and favorites management |
| Profile models and utilities | `src/app/features/profile/models/`, `src/app/features/profile/utils/` | Profile contract, avatar URLs, and initials |
| Shared search | `src/app/shared/search/` | Filters, sorting, paginated criteria |
| Shared UI | `src/app/shared/badge/`, `src/app/shared/toast/` | Base badges, notifications, and toast service |

## Behaviors to preserve

- `/list/:username` is public; editing controls appear only when
  `AuthService.user()?.username` matches the route parameter.
  This UI check does not replace backend authorization.
- `/` redirects to the authenticated user's library or to `/login`.
  `authGuard` protects game and company detail pages and profile settings and passes the requested URL
  to login. Public library and profile routes also remain available to guests.
- `AuthService` fetches `/api/me` at startup with a shared request and an 8-second
  timeout; it distinguishes anonymous sessions (401) from service unavailability.
  Login is form-urlencoded at `/api/auth/login`; logout uses `/api/auth/logout`.
- The interceptor handles `/api/`: before each mutation it fetches a fresh token
  from `/api/auth/csrf`; public entry and library search POSTs are excluded. It handles 401s
  with exceptions for `/api/auth/login`, `/api/me`, and public entry search. Do not replace this flow with JWT.
- Login accepts internal library, profile, profile settings, game and company detail routes as
  `returnUrl`. For other destinations it opens the user's library. The password
  is cleared after success.
- Preferences saves optional status, ownership and ranked platform IDs via `PUT /api/me/preferences`.
  Only new entries use these defaults, including from game details. Pick the first supported
  platform in preference order. Keep explicit overrides and all edits intact.
- Profile settings Security changes the signed-in user's password via `PUT /api/me/password`.
  The form verifies the confirmation locally and clears all password fields on success.
- The public library uses `POST /api/entries/library/search` with
  `EntrySearchCriteria(username)`. Use `GAME_TITLE_MATCH` on `game.name` for the
  title input. Filters and sorting run on the backend.
  The Filters panel uses `platform.id` and `ownership` with `EQUAL` or `IS_NULL`.
  Has notes uses `IS_NOT_BLANK` on `notes` without a value.
  Load reference platforms from `GET /api/entries/library/platforms?username=…`
  on first opening and refresh after CRUD. Clearing filters preserves sorting.
  The page size counts top-level cards. Cards load add-ons on first opening
  with `POST /api/entries/library/{parentId}/add-ons` when the response deferred
  them. Groups that only matched via add-ons open automatically. One add-on's
  details can be open at a time across the library.
  `switchMap` replaces previous requests. The UI appends 25 top-level groups at a time
  as the bottom control nears the viewport. Changing search criteria resets the
  list to page 0. After CRUD, the UI refreshes the loaded range in requests of
  up to 100 groups and anchors scroll to a nearby surviving card.
- Library layout: View profile opens the library owner's public profile.
  Add a game appears beside it for the owner.
- The editor and delete confirmation use native `<dialog>` elements
  (`showModal()` / `close()`). Repeated submissions and closing are blocked while saving/deleting.
- Entries require a selected game and nonblank title text; rating is optional,
  0–10; playtime is an optional nonnegative integer; notes allow up to 700 Unicode code points,
  including formatting markers. Expanded cards render inline `**bold**`, `*italic*`, and
  `~~strikethrough~~` and preserve line breaks.
  Only edit mode offers `amountSpent` in euros. Expanded cards hide it when null and show zero explicitly.
  Suggestion input uses `trim()`; empty notes are sent as null.
  Status and ownership are optional enum selections; labels live in `entry-labels.ts`.
- The editor emits `savedEntry` with the entry returned by the backend. The library
  reloads the current search; `game-journey` uses the result directly.
  Delete confirmation notifies its parent to refresh and show a toast.

## Commands and verification

Run from `frontend/`:

- `npm start`: Angular server on port 4200; `/api/**` proxies to `localhost:8080`.
- `npm run build`: production build; initial bundle budgets are 500 kB warning /
  1 MB error, and component SCSS budgets are 4 kB warning / 8 kB error.
- `npm run watch`: continuous development build.
- `npm test`: Angular's Vitest runner with jsdom; watch mode in an interactive terminal.
  Use `npm test -- --watch=false` for a single run. Specs live beside their source
  files. See [Testing](docs/TESTING.md) for commands, scope, and test conventions.
- Documentation-only changes do not require a build. For code changes, run relevant
  checks and report actual verification limits.

## Entry contracts and editing

`Entry` is separate from `SaveEntryRequest` and contains `EntryGame` (id, name,
coverImageId). Cards, editor dialogs, and delete confirmation read `game.name`.
Covers use IGDB's CDN with `t_cover_big`, lazy loading, and a No cover fallback
for missing or unavailable images.

The editor calls `GET /api/games/suggestions?name=...` after 3 characters and a
300 ms debounce. Selecting a result sets `gameId` and the official name; typing
again immediately clears `gameId` and cancels outdated requests. Saving requires
a valid selection. When editing, the title is read-only and suggestions are disabled.
POST and PUT send `gameId` and personal fields, without `title`.
Closing the dialog or selecting a game cancels the suggestion search.

On HTTP 409, the editor displays "This game is already in your library." and
keeps the dialog open with the entered values.

The reference platform is optional: `Entry.platform` exposes id/name and
`SaveEntryRequest.platformId` sends the selection. The editor fetches platforms
from `GET /api/games/{id}/platforms` after game selection and when editing,
canceling outdated requests. The backend checks that the platform belongs to the game.

In the editor, Status and Reference platform appear side by side on desktop.
Ownership and Notes are in More info, collapsed each time the dialog opens;
collapsing it preserves entered values.

Use `shared/select/` (`app-select`) with Reactive Forms for the library filters and
entry editor. The trigger uses daisyUI input styling and the popover uses
the shared `dropdown-panel` class from `src/tailwind.css`.

Achievements: `Entry` and `SaveEntryRequest` expose `achievementsUnlocked` and
`achievementsTotal`, optional nonnegative integers. Their inputs appear side by
side in More info; unlocked cannot exceed total when both are provided.
The card displays unlocked / total.

## Catalog navigation

Game and company detail links pass `CatalogBreadcrumbs.linkState()` through Angular Router.
The trail appears from the second page and shortens on revisits. Links from outside
the catalog (including navbar search) start a fresh trail.

## Game detail page

`features/games/pages/game-detail/` provides the protected, lazy-loaded `/game/:id`
route, using the internal ID and `GET /api/games/{id}`. The document title follows
the game name. Invalid IDs and 404s show Game not found; other errors show a message
without a manual retry control. Route changes cancel previous requests and scroll
to the top through `ViewportScroller`, including navigation between related games
within the same component.

The page contains the cover, Your journey, descriptions, details, and related games.
About and Storyline use native `details` and are omitted when text is absent.
`ExpandableText` shows Show all / Show less only when content actually overflows,
recalculating on resize. Empty relation categories are omitted.

`game-journey` is visible only to authenticated users and searches exclusively for
the entry matching the session username and `game.id`, regardless of navigation
origin. Loading and errors are separate from the game details, without a manual
retry control. It reuses `EntryEditorDialog` for editing or adding a preselected
game through `openForGame`. After saving, it uses the returned entry directly;
notes are not displayed in this section. `game-cover` handles the IGDB CDN and
fallbacks for both the main game and related games.

The cover and name in `EntryCard` link to `/game/:id`. They stop propagation to
avoid expanding the card during navigation. The rest of the row and the arrow
button still toggle details; links are not nested inside the expansion button.

The main cover enables `GameCover.zoomable`: it opens a native dialog with daisyUI
modal classes, an IGDB `t_1080p` image, and a darkened backdrop. Escape, the close
button, or an outside click closes it. Related-game covers only navigate.

## Company detail page

`features/companies/pages/company-detail/` provides the protected, lazy-loaded
`/company/:id` route. Game credits link to it by internal company ID. The page
uses `GET /api/companies/{id}` for the logo, name, optional display-ready
founding date and country, and ordered available roles. Missing founding dates
and countries display a dash. The first available role
is selected by default. Changing roles resets to page zero and cancels the
previous request. `GET /api/companies/{id}/games?role=…&page=…` returns 24 games
per page by default. Controls below the grid appear only for multiple pages.
Game results link back to `/game/:id`.
