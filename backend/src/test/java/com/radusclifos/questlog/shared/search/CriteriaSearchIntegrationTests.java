package com.radusclifos.questlog.shared.search;

import com.radusclifos.questlog.entry.Entry;
import com.radusclifos.questlog.entry.EntryOwnership;
import com.radusclifos.questlog.entry.EntryStatus;
import com.radusclifos.questlog.entry.repository.EntryRepository;
import com.radusclifos.questlog.game.Game;
import com.radusclifos.questlog.game.GameType;
import com.radusclifos.questlog.game.Genre;
import com.radusclifos.questlog.game.Platform;
import com.radusclifos.questlog.game.dto.GameSuggestion;
import com.radusclifos.questlog.game.repository.GameRepository;
import com.radusclifos.questlog.support.PostgresTest;
import com.radusclifos.questlog.user.User;
import com.radusclifos.questlog.user.repository.UserRepository;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.domain.Sort;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

@PostgresTest
@SpringBootTest
@Transactional
class CriteriaSearchIntegrationTests {

    @Autowired
    EntryRepository entries;

    @Autowired
    UserRepository users;

    @Autowired
    EntityManager em;

    @Autowired
    GameRepository games;

    @Test
    void collectionFiltersKeepPagesUniqueAndCanMatchDifferentElements() {
        var rpg = new Genre("RPG");
        var adventure = new Genre("Adventure");
        var pc = new Platform("PC");
        var type = new GameType("Main Game");
        for (var reference : List.of(rpg, adventure, pc, type)) em.persist(reference);
        var first = new Game("First", null);
        var second = new Game("Second", null);
        var third = new Game("Third", null);
        for (var game : List.of(first, second, third)) {
            game.getGenres().add(rpg);
            game.getPlatforms().add(pc);
            game.setGameType(type);
            em.persist(game);
        }
        first.getGenres().add(adventure);
        second.getGenres().add(adventure);
        em.flush();
        em.clear();

        var anyGenre = new FilterCriteria("genres.id", FilterOperator.IN, null, List.of(rpg.getId(), adventure.getId()));
        var criteria = new SearchCriteria(List.of(anyGenre), List.of(), 0, 1);
        games.validateCriteria(criteria);
        var page = games.searchWithCriteria(criteria);
        assertEquals(3, page.getTotalElements());
        assertEquals(List.of(first.getId()), page.map(Game::getId).getContent());
        var next = games.searchWithCriteria(new SearchCriteria(List.of(anyGenre), List.of(), 1, 1));
        assertEquals(List.of(second.getId()), next.map(Game::getId).getContent());

        var both = new SearchCriteria(List.of(
                new FilterCriteria("genres.id", FilterOperator.EQUAL, rpg.getId()),
                new FilterCriteria("genres.id", FilterOperator.EQUAL, adventure.getId()),
                new FilterCriteria("platforms.name", FilterOperator.EQUAL, "pc"),
                new FilterCriteria("gameType.name", FilterOperator.CONTAINS, "MAIN")),
                List.of(new SortCriteria("gameType.name", Sort.Direction.ASC)));
        games.validateCriteria(both);
        assertEquals(List.of(first.getId(), second.getId()), games.searchWithCriteria(both).map(Game::getId).getContent());
    }

    @Test
    void optionalSingularPathsKeepNullRelationsAndCollectionSortsAreRejected() {
        var type = new GameType("Main Game");
        em.persist(type);
        var missing = games.save(new Game("Missing", null));
        var present = new Game("Present", null);
        present.setGameType(type);
        games.saveAndFlush(present);
        var criteria = new SearchCriteria(List.of(new FilterCriteria("gameType.name", FilterOperator.IS_NULL, null)),
                List.of(new SortCriteria("gameType.name", Sort.Direction.ASC)));
        assertEquals(List.of(missing.getId()), games.searchWithCriteria(criteria).map(Game::getId).getContent());
        for (var field : List.of("genres", "genres.unknown", "genres..id", "name.id")) {
            assertThrows(org.springframework.web.server.ResponseStatusException.class,
                    () -> games.validateCriteria(new SearchCriteria(List.of(new FilterCriteria(field, FilterOperator.EQUAL, 1)), List.of())));
        }
        assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> games.validateCriteria(new SearchCriteria(List.of(), List.of(new SortCriteria("genres.name", Sort.Direction.ASC)))));
    }

    @Test
    void privateFieldsCannotBeFilteredOrSortedThroughRelationships() {
        assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> entries.validateCriteria(new SearchCriteria(List.of(
                        new FilterCriteria("user.passwordHash", FilterOperator.CONTAINS, "hash")), List.of())));
        assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> entries.validateCriteria(new SearchCriteria(List.of(),
                        List.of(new SortCriteria("user.passwordHash", Sort.Direction.ASC)))));
    }

    @Test
    void titleMatchingIsLimitedToNonblankLibraryTitleFilters() {
        for (var filter : List.of(
                new FilterCriteria("notes", FilterOperator.GAME_TITLE_MATCH, "hades"),
                new FilterCriteria("game.name", FilterOperator.GAME_TITLE_MATCH, " "),
                new FilterCriteria("game.name", FilterOperator.GAME_TITLE_MATCH, 42))) {
            assertThrows(org.springframework.web.server.ResponseStatusException.class,
                    () -> entries.validateCriteria(new SearchCriteria(List.of(filter), List.of())));
        }
    }

    @Test
    void nameSuggestionsRankExactThenPrefixThenSubstringBeforeApplyingLimit() {
        for (String name : List.of("Doom II", "Catacombs of Doom", "Doom", "A New Doom", "Doom 3",
                "Beyond Doom", "Dark Doom", "Brutal Doom")) {
            games.save(new Game(name, null));
        }
        games.save(new Game("Unrelated", null));
        assertEquals(List.of("Doom", "Doom 3", "Doom II", "A New Doom", "Beyond Doom"),
                games.findSuggestionsByName("dOoM", 5).stream()
                        .map(GameSuggestion::name).toList());
    }

    @Test
    void nameSuggestionsTreatWildcardsLiterally() {
        games.save(new Game("100xComplete", null));
        var literal = games.save(new Game("100%_Complete", null));
        var punctuation = games.saveAndFlush(new Game("Puzzle!\\Path", null));
        for (String query : List.of("%", "_", "%_")) {
            assertEquals(List.of(literal.getId()), games.findSuggestionsByName(query, 10)
                    .stream().map(GameSuggestion::id).toList(), query);
        }
        assertEquals(List.of(punctuation.getId()), games.findSuggestionsByName("!\\", 10)
                .stream().map(GameSuggestion::id).toList());
        assertTrue(games.findSuggestionsByName("not present", 10).isEmpty());
    }

    @Test
    void nameSuggestionsPrioritizeOrderedWordsAndFewerExtraWordsBeforeTypos() {
        for (String name : List.of("A League of Legends", "League of Legends", "Legends of the League",
                "League Legend", "League of Heroes", "League Legends Online")) {
            games.save(new Game(name, null));
        }

        assertEquals(List.of("League Legends Online", "League of Legends", "A League of Legends",
                        "Legends of the League", "League Legend"),
                games.findSuggestionsByName("league legends", 5).stream().map(GameSuggestion::name).toList());
        assertEquals(List.of("League Legends Online", "League of Legends"),
                games.findSuggestionsByName("league legends", 2).stream().map(GameSuggestion::name).toList());
    }

    @Test
    void nameSuggestionsAcceptOnlyTheLastWordAsAPrefixInOrderedTitleWords() {
        for (String name : List.of("League of Legends", "Z League of Legend", "League of Superlegends",
                "Legends of the League", "Leagues of Legends")) {
            games.save(new Game(name, null));
        }

        assertEquals(List.of("Z League of Legend", "League of Legends"),
                games.findSuggestionsByName("league legend", 5).stream().map(GameSuggestion::name).toList());
        assertEquals(List.of("League of Legends", "Z League of Legend"),
                games.findSuggestionsByName("league leg", 5).stream().map(GameSuggestion::name).toList());
        assertTrue(games.findSuggestionsByName("leagu leg", 5).isEmpty());
        assertTrue(games.findSuggestionsByName("league le", 5).isEmpty());
    }

    @Test
    void nameSuggestionsAcceptMissingPunctuation() {
        games.save(new Game("NieR:Automata", null));
        games.save(new Game("Baldur’s Gate 3", null));
        games.save(new Game("Dragon's Dogma", null));

        assertEquals(List.of("NieR:Automata"),
                games.findSuggestionsByName("nier automata", 5).stream().map(GameSuggestion::name).toList());
        for (String query : List.of("baldurs", "baldurs gate 3", "baldur's gate")) {
            assertEquals(List.of("Baldur’s Gate 3"),
                    games.findSuggestionsByName(query, 5).stream().map(GameSuggestion::name).toList(), query);
        }
        assertEquals(List.of("Dragon's Dogma"),
                games.findSuggestionsByName("dragons dog", 5).stream().map(GameSuggestion::name).toList());
    }

    @Test
    void nameSuggestionsHandleOneEditAndAdjacentTranspositions() {
        games.save(new Game("Hades", null));
        games.save(new Game("Doom", null));

        for (String query : List.of("Hdaes", "Haes", "Hadess", "Hadesz", "Hadez")) {
            assertEquals(List.of("Hades"),
                    games.findSuggestionsByName(query, 5).stream().map(GameSuggestion::name).toList(), query);
        }
        assertTrue(games.findSuggestionsByName("Dom", 5).isEmpty());
        assertTrue(games.findSuggestionsByName("Hxezz", 5).isEmpty());
    }

    @Test
    void suggestionsCorrectIndividualWordsAndKeepSequelNumbersDistinct() {
        for (String name : List.of("The Witcher 3: Wild Hunt", "The Witcher 2", "Hollow Knight: Silksong",
                "Assassin's Creed Odyssey", "Final Fantasy VIII", "Minecraft", "Elden Ring", "Hades")) {
            games.save(new Game(name, null));
        }
        assertEquals(List.of("The Witcher 3: Wild Hunt"), suggestions("wicher 3"));
        assertEquals(List.of("Hollow Knight: Silksong"), suggestions("hollow knigt silk"));
        assertEquals(List.of("Assassin's Creed Odyssey"), suggestions("assasin creed odysey"));
        assertEquals(List.of("Minecraft"), suggestions("minecft"));
        assertEquals(List.of("Elden Ring"), suggestions("elden rign"));
        assertEquals(List.of("Elden Ring"), suggestions("rign"));
        assertEquals(List.of("Elden Ring"), suggestions("rnig"));
        assertEquals(List.of("Elden Ring"), suggestions("eldenring"));
        assertEquals(List.of("Hades"), suggestions("hdaes"));
        assertTrue(suggestions("fantasyy VII").isEmpty());
        assertTrue(suggestions("wicher 4").isEmpty());
        assertTrue(suggestions("knigt knigt").isEmpty());
    }

    @Test
    void suggestionsMatchEquivalentNumeralsAfterLiteralResults() {
        for (String name : List.of("Dark Souls", "Dark Souls II", "Dark Souls III", "Dark Souls 2",
                "The Witcher 3: Wild Hunt", "GTA 8", "GTA IX", "Ys I", "Ys II", "Ys XXX", "Ys XXXI",
                "F1 Racing", "Cyberpunk 2077")) {
            games.save(new Game(name, null));
        }
        assertEquals(List.of("Dark Souls 2", "Dark Souls II"), suggestions("dark souls 2"));
        assertEquals(List.of("Dark Souls III"), suggestions("dark soulls 3"));
        assertEquals(List.of("The Witcher 3: Wild Hunt"), suggestions("the witcher iii"));
        assertEquals(List.of("GTA 8"), suggestions("gta viii"));
        assertEquals(List.of("GTA IX"), suggestions("9 gta"));
        assertEquals(List.of("Ys I"), suggestions("ys 1"));
        assertEquals(List.of("Ys XXX"), suggestions("ys 30"));
        assertTrue(suggestions("ys 31").isEmpty());
        assertTrue(suggestions("dark souls 1").isEmpty());
        assertTrue(suggestions("f i racing").isEmpty());
        assertTrue(suggestions("cyberpunk II").isEmpty());
        assertEquals(List.of("Cyberpunk 2077"), suggestions("cyberpunk 2"));
    }

    @Test
    void libraryMatchesNumeralsInBothDirectionsBeforePagination() {
        var user = users.save(new User("numerals", "Owner", "hash"));
        var second = entry(user, "Dark Souls II", null, null);
        var third = entry(user, "Dark Souls 3", null, null);
        for (var query : Map.of("dark souls 2", second, "dark souls III", third).entrySet()) {
            var criteria = new SearchCriteria(List.of(
                    new FilterCriteria("game.name", FilterOperator.GAME_TITLE_MATCH, query.getKey())),
                    List.of(), 0, 1);
            var page = entries.searchWithCriteria(forUser(criteria, user.getId()));
            assertEquals(1, page.getTotalElements());
            assertEquals(query.getValue().getId(), page.getContent().getFirst().getId());
        }
    }

    @Test
    void literalMatchesLeadAndMoreSimilarTyposFillTheRemainingSlots() {
        for (String name : List.of("Hades", "Hades II", "Hadesz Deluxe", "Aadesz")) {
            games.save(new Game(name, null));
        }
        assertEquals(List.of("Hadesz Deluxe", "Hades", "Hades II"),
                games.findSuggestionsByName("Hadesz", 3).stream().map(GameSuggestion::name).toList());
    }

    @Test
    void typeBreaksTextTiesBeforeLimitingButAnExactDlcStillWins() {
        var dlc = new GameType("DLC_Addon");
        var main = new GameType("Main Game");
        em.persist(dlc);
        em.persist(main);
        var addon = new Game("Quest Alpha", null);
        addon.setGameType(dlc);
        var base = new Game("Quest Alpha II", null);
        base.setGameType(main);
        games.saveAllAndFlush(List.of(addon, base));
        assertEquals(base.getId(), games.findSuggestionsByName("quest", 1).getFirst().id());
        assertEquals(addon.getId(), games.findSuggestionsByName("quest alpha", 1).getFirst().id());
    }

    private List<String> suggestions(String query) {
        return games.findSuggestionsByName(query, 10).stream().map(GameSuggestion::name).toList();
    }

    private Entry entry(User user, String title, Double score, EntryStatus status) {
        var entry = new Entry(new com.radusclifos.questlog.game.Game(title, null));
        entry.setUser(user);
        entry.setScore(score);
        entry.setStatus(status);
        em.persist(entry.getGame());
        return entries.saveAndFlush(entry);
    }

    private SearchCriteria forUser(SearchCriteria criteria, Long userId) {
        var filters = new ArrayList<>(criteria.getFilters());
        filters.add(new FilterCriteria("user.id", FilterOperator.EQUAL, userId));
        return new SearchCriteria(filters, criteria.getSorts(), criteria.getPageNumber(), criteria.getPageSize());
    }

    @Test
    void combinesFiltersConversionsScopesAndStableMultiSorts() {
        var user = users.save(new User("criteria-owner", "Owner", "hash"));
        var other = users.save(new User("criteria-other", "Other", "hash"));
        var first = entry(user, "Hollow Knight", 9.5, null);
        var second = entry(user, "hollow Knight", 9.5, EntryStatus.UNPLAYED);
        entry(user, "Hollow low", 5.0, EntryStatus.UNPLAYED);
        entry(user, "Hollow completed", 10.0, EntryStatus.COMPLETED);
        entry(other, "Hollow foreign", 9.5, null);
        var criteria = new SearchCriteria(List.of(
                new FilterCriteria("game.name", FilterOperator.CONTAINS, "HOLLOW"),
                new FilterCriteria("status", FilterOperator.IN, null, List.of("UNPLAYED")),
                new FilterCriteria("score", FilterOperator.GREATER_THAN, "8"),
                new FilterCriteria("score", FilterOperator.LESS_THAN, 10)),
                List.of(new SortCriteria("score", Sort.Direction.DESC), new SortCriteria("game.name", Sort.Direction.ASC)), 0, 1);
        criteria = forUser(criteria, user.getId());
        var page = entries.searchWithCriteria(criteria);
        assertEquals(2, page.getTotalElements());
        assertEquals(first.getId(), page.getContent().getFirst().getId());
        var next = entries.searchWithCriteria(new SearchCriteria(criteria.getFilters(), criteria.getSorts(), 1, 1));
        assertEquals(second.getId(), next.getContent().getFirst().getId());
    }

    @Test
    void nullAndEqualityFiltersAndLiteralWildcardSearch() {
        var user = users.save(new User("criteria-null", "Null", "hash"));
        var special = entry(user, "100%_! Game", null, null);
        entry(user, "100abc Game", 8.0, EntryStatus.COMPLETED);
        var criteria = new SearchCriteria(List.of(
                new FilterCriteria("game.name", FilterOperator.CONTAINS, "%_!"),
                new FilterCriteria("score", FilterOperator.IS_NULL, null)), List.of());
        var page = entries.searchWithCriteria(criteria);
        assertEquals(List.of(special.getId()), page.map(Entry::getId).getContent());
        var equal = new SearchCriteria(List.of(new FilterCriteria("score", FilterOperator.EQUAL, "8.0")), List.of());
        assertEquals(1, entries.searchWithCriteria(forUser(equal, user.getId())).getTotalElements());
    }

    @Test
    void repositoryRejectsNonexistentFieldsAndAcceptsRelationshipPaths() {
        var criteria = new SearchCriteria(List.of(new FilterCriteria("prezzo", FilterOperator.EQUAL, 10)), List.of());
        var error = assertThrows(org.springframework.web.server.ResponseStatusException.class,
                () -> entries.searchWithCriteria(criteria));
        assertEquals(400, error.getStatusCode().value());
        assertDoesNotThrow(
                () -> entries.validateCriteria(new SearchCriteria(List.of(new FilterCriteria("user.id", FilterOperator.EQUAL, 1L)), List.of())));
    }

    @Test
    void filtersAndSortsBasicFieldsWithoutAWhitelist() {
        var user = users.save(new User("basic-fields-owner", "Owner", "hash"));
        var first = entry(user, "First", 8.0, EntryStatus.PLAYING);
        first.setNotes("A memorable adventure");
        first.setPlaytime(42);
        first.setOwnership(EntryOwnership.OWN);
        entries.saveAndFlush(first);
        var second = entry(user, "Second", 7.0, EntryStatus.UNPLAYED);
        second.setNotes("Another adventure");
        second.setPlaytime(12);
        second.setOwnership(EntryOwnership.OWN);
        entries.saveAndFlush(second);
        var criteria = new SearchCriteria(List.of(
                new FilterCriteria("notes", FilterOperator.CONTAINS, "ADVENTURE"),
                new FilterCriteria("playtime", FilterOperator.GREATER_THAN, 10),
                new FilterCriteria("ownership", FilterOperator.EQUAL, "OWN")),
                List.of(new SortCriteria("playtime", Sort.Direction.DESC)));
        entries.validateCriteria(criteria);
        var result = entries.searchWithCriteria(forUser(criteria, user.getId()));
        assertEquals(List.of(first.getId(), second.getId()), result.map(Entry::getId).getContent());
    }

    @Test
    void sameEngineWorksWithAnotherEntityWithoutSchema() {
        var repository = games;
        var first = repository.save(new Game("Criteria Beta", null));
        repository.save(new Game("Criteria Alpha", null));
        var criteria = new SearchCriteria(List.of(new FilterCriteria("id", FilterOperator.EQUAL, first.getId().toString())),
                List.of(new SortCriteria("name", Sort.Direction.DESC)));
        var page = repository.searchWithCriteria(criteria);
        assertEquals(List.of(first.getId()), page.map(Game::getId).getContent());
    }

    @Test
    void inUsesValueListForNumbersAndEnums() {
        var user = users.save(new User("value-list-owner", "Owner", "hash"));
        var wanted = entry(user, "Matches list", 8.5, EntryStatus.PLAYING);
        entry(user, "Other score", 6.0, EntryStatus.PLAYING);
        entry(user, "Other status", 8.5, EntryStatus.COMPLETED);
        var criteria = new SearchCriteria(List.of(
                new FilterCriteria("score", FilterOperator.IN, "ignored", List.of(8.5, "9")),
                new FilterCriteria("status", FilterOperator.IN, "ignored", List.of("PLAYING"))), List.of());
        entries.validateCriteria(criteria);
        var result = entries.searchWithCriteria(forUser(criteria, user.getId()));
        assertEquals(List.of(wanted.getId()), result.map(Entry::getId).getContent());
    }

}
