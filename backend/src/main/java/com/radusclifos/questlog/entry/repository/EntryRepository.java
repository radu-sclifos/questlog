package com.radusclifos.questlog.entry.repository;

import com.radusclifos.questlog.entry.Entry;
import com.radusclifos.questlog.entry.EntryStatus;
import com.radusclifos.questlog.entry.repository.projection.LibraryAddOn;
import com.radusclifos.questlog.entry.repository.projection.ProfileTotals;
import com.radusclifos.questlog.entry.repository.projection.StatusCount;
import com.radusclifos.questlog.game.dto.GamePlatform;
import com.radusclifos.questlog.shared.search.SearchRepository;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.Query;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface EntryRepository extends SearchRepository<Entry, Long> {

    @Query("""
            select count(e) as totalGames, count(e.score) as ratedGames,
                   avg(e.score) as averageRating, sum(e.playtime) as loggedPlaytime
            from Entry e where e.user.id = :userId
            """)
    ProfileTotals profileTotals(Long userId);

    @Query("""
            select e.status as status, count(e) as amount from Entry e
            where e.user.id = :userId group by e.status
            """)
    List<StatusCount> profileStatuses(Long userId);

    @EntityGraph(attributePaths = {"game", "platform"})
    List<Entry> findByUserIdAndStatusOrderByGameNameAscIdAsc(Long userId,
                                                             EntryStatus status, Pageable pageable);

    @EntityGraph(attributePaths = "game")
    Optional<Entry> findByIdAndUserId(Long id, Long userId);

    @EntityGraph(attributePaths = {"game", "platform"})
    List<Entry> findByUserIdAndIdIn(Long userId, Collection<Long> ids);

    @Query("""
            select distinct new com.radusclifos.questlog.game.dto.GamePlatform(p.id, p.name)
            from Entry e join e.platform p
            where e.user.id = :userId
            order by p.name, p.id
            """)
    List<GamePlatform> findLibraryPlatforms(Long userId);

    @Query(value = """
            with candidates as (
                select child.id as child_id,
                       case when relation.relation_type = 'PARENT_GAME'
                            then relation.target_game_id else relation.source_game_id end as parent_game_id,
                       case when relation.relation_type = 'PARENT_GAME' then 2 else 1 end as priority
                from entries child
                join games game on game.id = child.game_id
                left join game_types type on type.id = game.game_type_id
                join game_relations relation on
                       (relation.target_game_id = child.game_id and relation.relation_type in ('DLC', 'EXPANSION'))
                    or (relation.source_game_id = child.game_id and relation.relation_type = 'PARENT_GAME'
                        and regexp_replace(lower(type.name), '[^a-z]', '', 'g') in ('dlc', 'dlcaddon', 'expansion'))
                where child.user_id = :userId
                  and coalesce(regexp_replace(lower(type.name), '[^a-z]', '', 'g'), '') <> 'standaloneexpansion'
                  and not exists (
                      select 1 from game_relations standalone
                      where standalone.target_game_id = child.game_id
                        and standalone.relation_type = 'STANDALONE_EXPANSION'
                  )
            ), ranked as (
                select child_id, parent_game_id, dense_rank() over (partition by child_id order by priority) as rank
                from candidates
            ), parents as (
                select child_id, min(parent_game_id) as parent_game_id
                from ranked
                where rank = 1
                group by child_id
                having count(distinct parent_game_id) = 1
            ), owned_links as (
                select link.child_id, parent.id as parent_id
                from parents link
                join entries parent on parent.game_id = link.parent_game_id and parent.user_id = :userId
            )
            select link.child_id as "childId", link.parent_id as "parentId"
            from owned_links link
            where not exists (select 1 from owned_links nested where nested.child_id = link.parent_id)
            """, nativeQuery = true)
    List<LibraryAddOn> findLibraryAddOns(Long userId);

}
