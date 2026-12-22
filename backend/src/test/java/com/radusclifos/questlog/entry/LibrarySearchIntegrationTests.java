package com.radusclifos.questlog.entry;

import com.radusclifos.questlog.entry.repository.EntryRepository;
import com.radusclifos.questlog.game.Game;
import com.radusclifos.questlog.game.GameRelation;
import com.radusclifos.questlog.game.GameRelationType;
import com.radusclifos.questlog.game.GameType;
import com.radusclifos.questlog.game.Platform;
import com.radusclifos.questlog.support.PostgresTest;
import com.radusclifos.questlog.user.User;
import com.radusclifos.questlog.user.repository.UserRepository;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.test.context.transaction.TestTransaction;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.WebApplicationContext;

import static org.hamcrest.Matchers.nullValue;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@PostgresTest
@SpringBootTest
@Transactional
class LibrarySearchIntegrationTests {

    @Autowired
    WebApplicationContext context;
    @Autowired
    UserRepository users;
    @Autowired
    EntryRepository entries;
    @Autowired
    EntityManager em;

    MockMvc mvc;
    Entry parent;
    Entry dlc;
    Entry expansion;
    Entry standalone;
    Entry orphan;
    Entry foreignParent;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
        if (!TestTransaction.isActive()) {
            return;
        }
        var owner = users.save(new User("grouped-owner", "Library Owner", "hash"));
        var visitor = users.save(new User("grouped-visitor", "Visitor", "hash"));
        var baseGame = game("PowerWash Simulator", null);
        var dlcGame = game("PowerWash Simulator: Back to the Future", null);
        var expansionType = new GameType("Expansion");
        em.persist(expansionType);
        var expansionGame = game("PowerWash Simulator: Seasonal Pack", expansionType);
        var standaloneGame = game("Independent Expansion", expansionType);
        var otherGame = game("A different game", null);
        var orphanGame = game("Unattached DLC", null);

        em.persist(new GameRelation(baseGame, dlcGame, GameRelationType.DLC));
        em.persist(new GameRelation(baseGame, expansionGame, GameRelationType.EXPANSION));
        em.persist(new GameRelation(expansionGame, baseGame, GameRelationType.PARENT_GAME));
        em.persist(new GameRelation(baseGame, standaloneGame, GameRelationType.STANDALONE_EXPANSION));
        em.persist(new GameRelation(standaloneGame, baseGame, GameRelationType.PARENT_GAME));
        em.persist(new GameRelation(otherGame, orphanGame, GameRelationType.DLC));

        parent = entry(owner, baseGame, EntryStatus.PLAYING, 6);
        dlc = entry(owner, dlcGame, EntryStatus.COMPLETED, 10);
        dlc.setNotes("Loved the DeLorean");
        dlc.setPlaytime(8);
        dlc.setOwnership(EntryOwnership.OWN);
        dlc.setAchievementsUnlocked(2);
        dlc.setAchievementsTotal(3);
        expansion = entry(owner, expansionGame, EntryStatus.UNPLAYED, 7);
        standalone = entry(owner, standaloneGame, EntryStatus.COMPLETED, 9);
        orphan = entry(owner, orphanGame, EntryStatus.COMPLETED, 8);
        foreignParent = entry(visitor, otherGame, EntryStatus.COMPLETED, 10);
        entries.flush();
    }

    @Test
    void guestCanFindNotesWithoutMatchingEmptyTextOrUnrelatedGames() throws Exception {
        parent.setNotes(" \t\n ");
        expansion.setNotes("");
        standalone.setNotes("A different game");
        entries.flush();

        mvc.perform(post("/entries/library/search").contentType("application/json").content("""
                        {"username":"grouped-owner","filters":[
                          {"field":"game.name","operator":"GAME_TITLE_MATCH","value":"PowerWash Simulator"},
                          {"field":"notes","operator":"IS_NOT_BLANK"}]}
                        """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.items[0].entryMatches").value(false))
                .andExpect(jsonPath("$.items[0].addOnCount").value(1))
                .andExpect(jsonPath("$.items[0].addOns[0].notes").value("Loved the DeLorean"));
    }

    @Test
    void guestCanFilterByReferencePlatformAndOwnershipAcrossGroups() throws Exception {
        var pc = new Platform("PC");
        var console = new Platform("Console");
        var other = new Platform("Other");
        em.persist(pc);
        em.persist(console);
        em.persist(other);
        parent.setPlatform(pc);
        dlc.setPlatform(pc);
        standalone.setPlatform(console);
        standalone.setOwnership(EntryOwnership.OWN);
        foreignParent.setPlatform(other);
        entries.flush();

        mvc.perform(get("/entries/library/platforms").param("username", "grouped-owner"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].name").value("Console"))
                .andExpect(jsonPath("$[1].id").value(pc.getId()));

        mvc.perform(post("/entries/library/search").contentType("application/json").content("""
                        {"username":"grouped-owner","filters":[
                          {"field":"platform.id","operator":"EQUAL","value":%d},
                          {"field":"ownership","operator":"EQUAL","value":"OWN"}]}
                        """.formatted(pc.getId())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.items[0].entryMatches").value(false))
                .andExpect(jsonPath("$.items[0].addOns[0].id").value(dlc.getId()));

        mvc.perform(post("/entries/library/search").contentType("application/json").content("""
                        {"username":"grouped-owner","filters":[
                          {"field":"platform.id","operator":"IS_NULL"},
                          {"field":"ownership","operator":"IS_NULL"}]}
                        """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(2));
    }

    @Test
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    void guestSearchStartsItsOwnReadTransaction() throws Exception {
        var emptyLibrary = users.save(new User("grouped-empty", "Empty Library", "hash"));
        try {
            mvc.perform(post("/entries/library/search").contentType("application/json")
                            .content("{\"username\":\"grouped-empty\"}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.totalElements").value(0));
        } finally {
            users.deleteById(emptyLibrary.getId());
        }
    }

    @Test
    void pagesGroupsByTheBaseGameAndFetchesOnlyTheOwnersAddOnsOnDemand() throws Exception {
        var query = """
                {"username":"grouped-owner","pageSize":2,"pageNumber":%d,
                 "sorts":[{"field":"score","direction":"DESC"}]}
                """;
        mvc.perform(post("/entries/library/search").contentType("application/json").content(query.formatted(0)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.totalPages").value(2))
                .andExpect(jsonPath("$.items[0].entry.id").value(standalone.getId()))
                .andExpect(jsonPath("$.items[1].entry.id").value(orphan.getId()));
        mvc.perform(post("/entries/library/search").contentType("application/json").content(query.formatted(1)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].entry.id").value(parent.getId()))
                .andExpect(jsonPath("$.items[0].addOnCount").value(2))
                .andExpect(jsonPath("$.items[0].addOns").value(nullValue()));
        mvc.perform(post("/entries/library/{parentId}/add-ons", parent.getId())
                        .contentType("application/json").content(query.formatted(1)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].id").value(dlc.getId()))
                .andExpect(jsonPath("$[0].notes").value("Loved the DeLorean"))
                .andExpect(jsonPath("$[0].playtime").value(8))
                .andExpect(jsonPath("$[0].ownership").value("OWN"))
                .andExpect(jsonPath("$[0].achievementsUnlocked").value(2))
                .andExpect(jsonPath("$[0].achievementsTotal").value(3))
                .andExpect(jsonPath("$[1].id").value(expansion.getId()));
        mvc.perform(post("/entries/library/{parentId}/add-ons", foreignParent.getId())
                        .contentType("application/json").content(query.formatted(0)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void childMatchesSurfaceTheirParentAsContextAndUseTheirOwnStatusAndSort() throws Exception {
        mvc.perform(post("/entries/library/search").contentType("application/json").content("""
                        {"username":"grouped-owner","pageSize":1,
                         "filters":[{"field":"status","operator":"EQUAL","value":"COMPLETED"}],
                         "sorts":[{"field":"score","direction":"DESC"}]}
                        """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(3))
                .andExpect(jsonPath("$.items[0].entry.id").value(parent.getId()))
                .andExpect(jsonPath("$.items[0].entryMatches").value(false))
                .andExpect(jsonPath("$.items[0].addOnCount").value(1))
                .andExpect(jsonPath("$.items[0].addOns[0].id").value(dlc.getId()));
        mvc.perform(post("/entries/library/search").contentType("application/json").content("""
                        {"username":"grouped-owner",
                         "filters":[{"field":"game.name","operator":"CONTAINS","value":"BACK TO THE FUTURE"}]}
                        """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.items[0].entry.id").value(parent.getId()))
                .andExpect(jsonPath("$.items[0].entryMatches").value(false))
                .andExpect(jsonPath("$.items[0].addOns[0].id").value(dlc.getId()));
        mvc.perform(post("/entries/search").contentType("application/json").content("""
                        {"username":"grouped-owner",
                         "filters":[{"field":"game.name","operator":"CONTAINS","value":"BACK TO THE FUTURE"}]}
                        """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].id").value(dlc.getId()));
    }

    @Test
    void fuzzyTitleFilterKeepsStatusAndGroupsOnlyMatchingAddOns() throws Exception {
        mvc.perform(post("/entries/library/search").contentType("application/json").content("""
                        {"username":"grouped-owner","filters":[
                          {"field":"game.name","operator":"GAME_TITLE_MATCH","value":"powrwash futre"},
                          {"field":"status","operator":"EQUAL","value":"COMPLETED"}]}
                        """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.items[0].entry.id").value(parent.getId()))
                .andExpect(jsonPath("$.items[0].entryMatches").value(false))
                .andExpect(jsonPath("$.items[0].addOnCount").value(1))
                .andExpect(jsonPath("$.items[0].addOns[0].id").value(dlc.getId()));
    }

    @Test
    void typedParentLinksWorkWithoutAReciprocalExpansionLink() throws Exception {
        var fallbackGame = game("Supplement", expansion.getGame().getGameType());
        var fallback = entry(parent.getUser(), fallbackGame, EntryStatus.COMPLETED, 5);
        em.persist(new GameRelation(fallbackGame, parent.getGame(), GameRelationType.PARENT_GAME));
        entries.flush();
        mvc.perform(post("/entries/library/{parentId}/add-ons", parent.getId())
                        .contentType("application/json").content("""
                                {"username":"grouped-owner","sorts":[{"field":"score","direction":"ASC"}]}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].id").value(fallback.getId()));
    }

    private Game game(String name, GameType type) {
        var game = new Game(name, null);
        game.setGameType(type);
        em.persist(game);
        return game;
    }

    private Entry entry(User user, Game game, EntryStatus status, double score) {
        var entry = new Entry(game);
        entry.setUser(user);
        entry.setStatus(status);
        entry.setScore(score);
        return entries.save(entry);
    }

}
