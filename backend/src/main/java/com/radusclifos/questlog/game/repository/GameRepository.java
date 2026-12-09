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
            with search_input as (
                select upper(:name) as title,
                       replace(replace(replace(upper(:name), '!', '!!'), '%', '!%'), '_', '!_') as literal_pattern,
                       char_length(upper(:name)) as title_length,
                       array_remove(regexp_split_to_array(upper(:name), '[^[:alnum:]]+'), '') as words
            ), direct_matches as (
                select g.id, lower(g.name) as sort_name, 0 as extra_words,
                       case when upper(g.name) = input.title then 0
                            when strpos(upper(g.name), input.title) = 1 then 1
                            else 2 end as priority
                from games g cross join search_input input
                where upper(g.name) like ('%' || input.literal_pattern || '%') escape '!'
                order by priority, sort_name, g.id
                limit :maxResults
            ), word_matches as (
                select g.id, lower(g.name) as sort_name,
                       cardinality(array_remove(regexp_split_to_array(upper(g.name), '[^[:alnum:]]+'), ''))
                           - cardinality(input.words) as extra_words,
                       case when upper(g.name) ~ ('\\m' || array_to_string(input.words, '\\M.*\\m') || '\\M')
                            then 3 else 4 end as priority
                from games g cross join search_input input
                where cardinality(input.words) >= 2
                  and regexp_split_to_array(upper(g.name), '[^[:alnum:]]+') @> input.words
                  and not exists (
                      select word from unnest(input.words) as terms(word)
                      group by word
                      having count(*) > cardinality(array_positions(
                          regexp_split_to_array(upper(g.name), '[^[:alnum:]]+'), word))
                  )
                  and not exists (select 1 from direct_matches d where d.id = g.id)
                order by priority, extra_words, sort_name, g.id
                limit (select :maxResults - count(*) from direct_matches)
            ), complete_matches as (
                select * from direct_matches
                union all select * from word_matches
            ), last_word_prefix_input as materialized (
                select trim_array(words, 1) as complete_words,
                       '\\m' || array_to_string(words, '\\M.*\\m') as title_pattern,
                       cardinality(words) as word_count
                from search_input
                where cardinality(words) >= 2 and char_length(words[cardinality(words)]) >= 3
            ), last_word_prefix_matches as (
                select g.id, lower(g.name) as sort_name,
                       cardinality(array_remove(regexp_split_to_array(upper(g.name), '[^[:alnum:]]+'), ''))
                           - input.word_count as extra_words,
                       5 as priority
                from games g cross join last_word_prefix_input input
                where regexp_split_to_array(upper(g.name), '[^[:alnum:]]+') @> input.complete_words
                  and upper(g.name) ~ input.title_pattern
                  and not exists (select 1 from complete_matches m where m.id = g.id)
                order by extra_words, sort_name, g.id
                limit (select :maxResults - count(*) from complete_matches)
            ), text_matches as (
                select * from complete_matches
                union all select * from last_word_prefix_matches
            ), typo_input as materialized (
                select title, title_length from search_input
                where title_length <= 255
                  and char_length(regexp_replace(title, '[^[:alnum:]]', '', 'g')) >= 4
            ), transpositions as (
                select left(title, position - 1) || substr(title, position + 1, 1)
                       || substr(title, position, 1) || substr(title, position + 2) as title
                from typo_input cross join generate_series(1, title_length - 1) as positions(position)
            ), typo_matches as (
                select g.id, lower(g.name) as sort_name, 0 as extra_words, 6 as priority
                from games g cross join typo_input input
                where char_length(upper(g.name)) between input.title_length - 1 and least(input.title_length + 1, 255)
                  and (case when char_length(upper(g.name)) <= 255
                            then levenshtein_less_equal(upper(g.name), input.title, 1) = 1 end
                       or upper(g.name) in (select title from transpositions))
                  and not exists (select 1 from text_matches m where m.id = g.id)
                order by sort_name, g.id
                limit (select :maxResults - count(*) from text_matches)
            ), matches as (
                select * from text_matches
                union all select * from typo_matches
            )
            select g.id, g.name, g.cover_image_id, g.first_release_date
            from matches join games g on g.id = matches.id
            order by matches.priority, matches.extra_words, matches.sort_name, g.id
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
