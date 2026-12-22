# Game catalog

Catalog metadata is stored separately from personal library data; entries reference
imported games through a required game_id. The incremental Spring Batch importer
is described in [CATALOG_IMPORT.md](CATALOG_IMPORT.md).

## Game

Catalog naming uses standalone domain names and retains Game only for types and
associations that need that context:

| Java entity | SQL table |
| --- | --- |
| Game | games |
| Engine | engines |
| Genre | genres |
| Platform | platforms |
| Company | companies |
| Franchise | franchises |
| Series | series |
| GameType | game_types |
| GameCompany | game_companies |
| GameRelation | game_relations |

Simple join tables are game_engines, game_genres, game_platforms and
game_franchises and game_series.

- Internal generated ID and optional unique IGDB ID.
- Name, first release date (SQL DATE / Java LocalDate), summary and storyline.
- Game type and cover image ID.
- Platforms, genres, engines, franchises and series through join tables.
- Company involvements with developer, publisher, porting and supporting roles.
- Directed links to other imported games.

Engine is the Java entity stored in engines; Game.engines uses the game_engines
join table with game_id and engine_id. The provider field game_engines is
mapped to this collection by the importer.

Series are imported from IGDB collections and remain distinct from franchises.
Both use page-scoped reference preloading and many-to-many associations.

Optional provider metadata stays nullable when IGDB does not supply it.
Games are created only by the IGDB importer, with no frontend creation endpoint.
Game names and cover image IDs use TEXT without an application-defined length limit.
Game names must still be nonblank.
The importer converts IGDB release timestamps using UTC.
Reference entities have internal IDs, optional unique IGDB IDs and names; game
types are data, not hardcoded IGDB enum numbers.

The persistent name replaces the old title column. The REST DTO returns name and coverImageId through its mapper. Clients construct cover URLs
from the image ID and desired size; the full URL is not persisted.
Criteria queries on Game use name; Entry uses game.name for the catalog title.

## Directed relations

GameRelation stores source, target and an application-owned enum:

- DLC, EXPANSION, STANDALONE_EXPANSION.
- REMAKE, REMASTER, PORT, EXPANDED_GAME, FORK.
- VERSION_OF: source is an edition of target.
- PARENT_GAME: target is the source game's parent in IGDB.

Self references and duplicate triples are rejected by PostgreSQL.
The importer retains raw parent references alongside explicit typed links,
preserving the provider's direction. Similar-game recommendations are excluded.
Both endpoints must exist locally. pending_game_relations persists source references
whose targets are absent. Existing targets are linked immediately. The second
step resolves pending rows when possible and deletes them atomically, without
triggering recursive imports.

Associations are lazy and do not cascade removals into shared catalog data.
Persist reference rows, games, company involvements and relations explicitly in
that order. Inverse collections are read after reload; callers managing an
already loaded graph must also maintain its in-memory consistency.

## Library grouping

`GET /api/entries/library/platforms?username=…` returns the distinct reference
platforms used by that library, including add-ons, ordered by name and ID.
It shares the public library search quota. Filter by `platform.id` (internal
ID) and `ownership` (enum name) using `EQUAL`, or use `IS_NULL` without a
value for entries missing either field. Use `IS_NOT_BLANK` on `notes` without
a value to exclude null, empty and whitespace-only notes. All criteria apply
to the same entry.

`POST /api/entries/library/search` accepts the same criteria as the flat
`POST /api/entries/search`. Each item carries the top-level `entry`, an
`entryMatches` flag, the matching `addOnCount`, and the matching `addOns`.
Without filters, `addOns` is null. The client can retrieve all of a group's
add-ons in one request through `POST /api/entries/library/{parentId}/add-ons`,
using the same criteria and the parent entry's ID. Both entries must belong to
the requested library.

DLC and expansion relations take precedence over a reverse `PARENT_GAME` link
supported by the corresponding game type. Standalone expansions, entries without
their parent in the library, and entries with ambiguous parent links stay
top-level. The library displays one level of add-ons.

The database filters and sorts entry IDs. The library service groups those IDs
and pages the top-level results before loading entry details. A matching parent
sets the group's sort position. A parent included for context takes the position
of its first matching add-on. Counts and page boundaries refer to top-level
results. The flat endpoint still returns individual entries for direct lookups.

## Database and verification

V1__baseline.sql creates the complete application, catalog, pending relations and Spring Batch schema from scratch. It contains the final table definitions and constraints, without historical ALTER or data migration statements. This consolidated history requires an empty database, including flyway_schema_history. Hibernate remains configured with ddl-auto=validate.

GameCatalogIntegrationTests checks the mapping, full release date, join tables,
company roles and relation direction against PostgreSQL started by Testcontainers.
Start Docker and run (no database environment variables are needed):

    ./mvnw -Dtest=GameCatalogIntegrationTests,CriteriaSearchIntegrationTests test

GameControllerTests verifies the game REST contract; GameRelationTests checks
self-reference rejection before persistence.

## Search paths

The shared search builder accepts dotted paths such as gameType.name, genres.id,
platforms.id and series.id. Each filter crossing a collection uses its own EXISTS:
IN matches any listed value, while repeated EQUAL filters require all values,
possibly on different collection elements. Empty collections do not satisfy these
filters; IS_NULL on a collection path checks a null field on an existing element.
Sorting accepts basic fields and singular paths, but rejects collection paths.
SearchIgnore excludes private fields from both filters and sorts.
All game and company APIs require an active QuestLog session. POST /games/search
also requires a CSRF token. It accepts SearchCriteria and returns items, page, size,
totalElements and totalPages. Search fields use entity names (name, genres.id,
series.id). Response items use name rather than the previous title field.
`GET /games/suggestions?name=Holl&limit=10` returns case-insensitive suggestions.
The search trims surrounding whitespace and requires a nonblank name. The limit
defaults to 10 and must be at least 1. Exact matches come first, followed by
prefix and substring matches. These matches treat search text literally.

When slots remain, `game_title_candidates` uses GIN indexes to narrow the
catalog by the longest normalized term or by complete short words. Its trigram
thresholds apply only inside the function. `game_title_rank` then checks each
candidate. Normalization removes straight and curly apostrophes and treats other
punctuation as separators, so `baldurs gate 3` can find `Baldur’s Gate 3`.

From V5, whole words representing 1–30 and I–XXX are equivalent in both
directions. For example, `dark souls 2` finds `Dark Souls II` and `witcher iii`
finds `The Witcher 3`. This preserves literal matches and leaves mixed words
such as `F1` intact. A title without a number has no implicit first installment.

1. Complete words can have intervening words. In-order matches precede reordered
   ones. Each occurrence of a repeated term needs its own title word.
2. In an ordered multi-word query, the last term can be a prefix from three
   letters, as in `league legend` for `League of Legends`.
3. Fuzzy matches require words in order. Terms of 4–6 characters allow one
   edit or adjacent swap, and terms of 7–255 allow up to two edits. Digits and
   Roman numerals are excluded from typo correction. Literal substring matching
   still applies. Examples include `wicher 3` and `hollow knigt silk`.

Within the fuzzy tier, higher trigram word similarity wins. Text ties favor
main games, remakes, remasters, standalone expansions, other or unknown types,
expansions, then DLC. Remaining ties use fewer title words for the nonliteral
tiers, then case-insensitive name and ID. The response has no total count.

Entry searches accept `GAME_TITLE_MATCH` on `game.name` with a nonblank string.
The library uses `game_title_rank` as a predicate within the user's entries,
without the suggestion limit or type ordering. Status, sorting, grouping and
pagination still apply. `CONTAINS` retains its literal substring behavior.

## Game responses

Search and GET /games/{id} return the complete GameDto:
id, igdbId, name, firstReleaseDate, summary, storyline, coverImageId, gameType,
platforms, genres, engines, franchises, series, involvedCompanies and relations.
GenreDto, PlatformDto, EngineDto, FranchiseDto, SeriesDto, GameTypeDto and
CompanyDto contain id, igdbId and name. GameCompanyDto contains the
company reference plus developer, publisher, porting and supporting flags.
The reference contains the internal ID, IGDB ID and name. The API omits the
country, founding date and logo fields stored in `companies`.

`GET /api/companies/{id}` returns company details by internal ID, or 404
if the company does not exist. The response includes `id`, `igdbId`, `name`,
`country`, `foundedDate`, `logoImageId` and `roles`. The founding date is a display string
(`dd/MM/yyyy`, `MM/yyyy`, or `yyyy`) or null when unavailable. Existing numeric
format references display only the year until an associated game is reimported
with the expanded format. The backend
looks up the English country name in its bundled UN M49 data. Missing or unknown
codes produce a null `country`.

`roles` lists the roles with at least one game in the local catalog, in display
order: `developer`, `publisher`, `porting`, `supporting`.
`GET /api/companies/{id}/games?role=developer&page=0&size=24` returns a page of
`GameSummaryDto` records for the requested role, sorted by name and internal ID.
The response contains `items`, `page`, `size`, `totalElements` and `totalPages`.
Page numbers start at zero. The default size is 24 and the maximum is 100.
A game can appear under multiple roles. A known company with no matches returns
an empty page. Invalid pagination and missing or invalid roles return 400.
Unknown companies return 404.

GameRelationDto contains relationType and a GameSummaryDto with id,
igdbId, name and coverImageId; they do not recursively include related games.
Missing collections are returned as empty arrays and optional metadata as null.
GameService maps lazy associations within a transaction; collection batching
avoids loading each game's collections individually on search pages.
Suggestions use GameSuggestion (id, name, coverImageId and firstReleaseDate), selected directly from the
database without loading game entities or their associations.

## Entries linked to games

entries.game_id is required, references games.id, and has its own index. The V1
column order starts with id, game_id, user_id. Entry no longer persists a title;
cover images remain catalog data. Entry has a lazy ManyToOne to Game with no
cascade, and Game does not need an inverse entries collection.
EntryDto is the HTTP response for entry detail, create, update and search
items. It contains personal entry fields plus EntryGameDto (id, name,
coverImageId). No complete GameDto or catalog collections are loaded for it.
POST /entries and PUT /entries/{id} accept SaveEntryRequest with required positive
gameId instead of title. The game must already exist (404 otherwise); the user is
resolved from the authenticated principal. Updates verify ownership before
resolving the game and never modify catalog data. Other editable fields retain
the existing replacement semantics.
Filters and sorts for the entry title now use game.name, including the default
sort. The frontend can construct image URLs from game.coverImageId.

A named entries_user_game_unique constraint enforces one entry per user and game.
Create and update flush inside the service and map only this constraint violation
to 409 Conflict. Other integrity errors are not treated as duplicates. No
preflight existence query is needed; the database also protects concurrent writes.

Entry updates must retain their existing gameId; a different gameId returns 400.
The editor displays the existing game name as read-only when editing.


## Reference platform and achievements

GET /games/{id}/platforms returns the game's available platforms as GamePlatform
(id and name). SaveEntryRequest accepts an optional positive platformId; when
provided, it must belong to the selected game or the backend returns 400.
EntryDto includes the selected platform as id/name when present.

SaveEntryRequest and EntryDto also expose achievementsUnlocked and achievementsTotal.
Both are optional nonnegative integers. When both are present, unlocked must not
exceed total; the service validates this relationship before saving.
