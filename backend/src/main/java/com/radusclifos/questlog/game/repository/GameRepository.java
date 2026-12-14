package com.radusclifos.questlog.game.repository;

import com.radusclifos.questlog.game.Game;
import com.radusclifos.questlog.game.dto.GamePlatform;
import com.radusclifos.questlog.game.dto.GameSuggestion;
import com.radusclifos.questlog.shared.search.SearchRepository;
import org.springframework.data.jpa.repository.Query;

import java.util.Collection;
import java.util.List;
import java.util.Optional;


public interface GameRepository extends SearchRepository<Game, Long> {

    @Query(value = """
            with types as (
                select id, case regexp_replace(lower(name), '[^a-z]', '', 'g')
                    when 'maingame' then 0 when 'remake' then 1 when 'remaster' then 2
                    when 'standaloneexpansion' then 3 when 'expansion' then 5
                    when 'dlc' then 6 when 'dlcaddon' then 6 else 4 end as type_rank
                from game_types
            ), direct as materialized (
                select g.id, lower(g.name) as sort_name, coalesce(t.type_rank, 4) as type_priority,
                       case when upper(g.name) = upper(:name) then 0
                            when starts_with(upper(g.name), upper(:name)) then 1 else 2 end as priority
                from games g left join types t on t.id = g.game_type_id
                where upper(g.name) like ('%' || replace(replace(replace(upper(:name),
                      '!', '!!'), '%', '!%'), '_', '!_') || '%') escape '!'
                order by priority, type_priority, sort_name, g.id
                limit :maxResults
            ), candidates as materialized (
                select g.*, game_title_rank(g.name, :name) as priority
                from game_title_candidates(:name) g
                where not exists (select 1 from direct d where d.id = g.id)
            ), additional as (
                select g.id, lower(g.name) as sort_name, coalesce(t.type_rank, 4) as type_priority, g.priority,
                       cardinality(string_to_array(game_search_title(g.name), ' ')) as word_count,
                       case when g.priority = 6 then word_similarity(game_search_title(:name),
                            game_search_title(g.name)) end as similarity
                from candidates g left join types t on t.id = g.game_type_id
                where g.priority is not null
                order by g.priority, similarity desc, type_priority, word_count, sort_name, g.id
                limit (select :maxResults - count(*) from direct)
            ), matches as (
                select *, 0 as word_count, cast(null as real) as similarity from direct
                union all select * from additional
            )
            select g.id, g.name, g.cover_image_id, g.first_release_date
            from matches join games g on g.id = matches.id
            order by matches.priority, matches.similarity desc, matches.type_priority,
                     matches.word_count, matches.sort_name, g.id
            """, nativeQuery = true)
    List<GameSuggestion> findSuggestionsByName(String name, int maxResults);

    // Select only the fields needed by the platform picker.
    @Query("""
            select new com.radusclifos.questlog.game.dto.GamePlatform(
                p.id, p.name
            )
            from Game g join g.platforms p where g.id = :gameId
            order by lower(p.name), p.id
            """)
    List<GamePlatform> findPlatformsByGameId(Long gameId);

    Optional<Game> findByIgdbId(Long igdbId);

    List<Game> findAllByIgdbIdIn(Collection<Long> igdbIds);

}
