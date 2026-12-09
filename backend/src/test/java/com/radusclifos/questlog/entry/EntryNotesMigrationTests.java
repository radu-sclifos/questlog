package com.radusclifos.questlog.entry;

import com.radusclifos.questlog.support.PostgresTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.transaction.annotation.Transactional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

@PostgresTest
@SpringBootTest
@Transactional
class EntryNotesMigrationTests {

    @Autowired
    JdbcTemplate jdbc;

    @Test
    void truncatesOnlyNotesAboveTheLimit() {
        // A temporary table shadows entries on this connection and models the V1 column.
        jdbc.execute("CREATE TEMP TABLE entries (id INTEGER PRIMARY KEY, notes VARCHAR(2000)) ON COMMIT DROP");
        String boundary = "a".repeat(699) + "🎮";
        jdbc.update("INSERT INTO pg_temp.entries VALUES (1, ?), (2, ?), (3, NULL), (4, ?)",
                boundary + "tail", "Short note", boundary);

        jdbc.execute((ConnectionCallback<Void>) connection -> {
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migration/V2__limit_entry_notes.sql"));
            return null;
        });

        assertEquals(boundary, jdbc.queryForObject("SELECT notes FROM pg_temp.entries WHERE id = 1", String.class));
        assertEquals("Short note", jdbc.queryForObject("SELECT notes FROM pg_temp.entries WHERE id = 2", String.class));
        assertNull(jdbc.queryForObject("SELECT notes FROM pg_temp.entries WHERE id = 3", String.class));
        assertEquals(boundary, jdbc.queryForObject("SELECT notes FROM pg_temp.entries WHERE id = 4", String.class));
    }
}
