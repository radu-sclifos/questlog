package com.radusclifos.questlog.entry.service;

import com.radusclifos.questlog.entry.Entry;
import com.radusclifos.questlog.entry.dto.EntryDto;
import com.radusclifos.questlog.entry.dto.EntryPage;
import com.radusclifos.questlog.entry.dto.EntrySearchCriteria;
import com.radusclifos.questlog.entry.dto.LibraryGroupDto;
import com.radusclifos.questlog.entry.dto.LibraryPage;
import com.radusclifos.questlog.entry.dto.SaveEntryRequest;
import com.radusclifos.questlog.entry.mapper.EntryMapper;
import com.radusclifos.questlog.entry.repository.EntryRepository;
import com.radusclifos.questlog.entry.repository.projection.LibraryAddOn;
import com.radusclifos.questlog.game.Game;
import com.radusclifos.questlog.game.dto.GamePlatform;
import com.radusclifos.questlog.game.repository.GameRepository;
import com.radusclifos.questlog.shared.search.FilterCriteria;
import com.radusclifos.questlog.shared.search.FilterOperator;
import com.radusclifos.questlog.user.service.UserService;
import io.micrometer.common.util.StringUtils;
import org.hibernate.exception.ConstraintViolationException;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.security.Principal;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@Transactional(readOnly = true)
public class EntryService {

    private static final Set<String> SEARCH_FILTER_FIELDS = Set.of(
            "game.name", "game.id", "status", "score", "notes", "playtime", "ownership", "platform.id");
    private static final Set<String> SEARCH_SORT_FIELDS = Set.of("status", "game.name", "score", "playtime");

    private final EntryRepository entryRepository;
    private final EntryMapper entryMapper;
    private final UserService userService;
    private final GameRepository games;

    @Autowired
    public EntryService(EntryRepository entryRepository, EntryMapper entryMapper, UserService userService, GameRepository games) {
        this.entryRepository = entryRepository;
        this.entryMapper = entryMapper;
        this.userService = userService;
        this.games = games;
    }

    public EntryPage search(EntrySearchCriteria criteria) {
        prepareSearch(criteria);
        return entryMapper.toDtoPage(entryRepository.searchWithCriteria(criteria));
    }

    private Long prepareSearch(EntrySearchCriteria criteria) {
        if (criteria == null || StringUtils.isBlank(criteria.getUsername()) || criteria.getUsername().length() > 40) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A valid username is required");
        }

        entryRepository.validateCriteria(criteria);
        for (var filter : criteria.getFilters()) {
            if (!SEARCH_FILTER_FIELDS.contains(filter.getField())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Filter field is not allowed for library search");
            }
        }
        for (var sort : criteria.getSorts()) {
            if (!SEARCH_SORT_FIELDS.contains(sort.getField())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Sort field is not allowed for library search");
            }
        }

        var userId = userService.find(criteria.getUsername()).getId();
        criteria.addFilter(new FilterCriteria("user.id", FilterOperator.EQUAL, userId));

        // Preserve each sort's priority and direction when applying the status order.
        criteria.getSorts().replaceAll(sort -> {
            if ("status".equals(sort.getField())) {
                return EntrySearchDefaults.statusSort(sort.getDirection());
            }
            return sort;
        });

        if (criteria.getSorts().isEmpty()) { // Default sorting rules for entry searches without explicit sorts
            criteria.setSorts(EntrySearchDefaults.sorts());
        }

        return userId;
    }

    // Check if the Entry is owned by the Principal
    private Entry owned(Principal principal, Long id) {
        return entryRepository.findByIdAndUserId(id, userService.current(principal).getId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Entry not found"));
    }

    public EntryDto get(Principal principal, Long id) {
        return entryMapper.toDto(owned(principal, id));
    }

    @Transactional
    public EntryDto create(Principal principal, SaveEntryRequest request) {
        var user = userService.current(principal);
        // get entry Entity with Game already set
        var entry = entryMapper.toEntity(request, findGame(request.getGameId()));
        entry.setUser(user);
        setPlatform(entry, request.getPlatformId());
        return entryMapper.toDto(save(entry));
    }

    @Transactional
    public EntryDto update(Principal principal, Long id, SaveEntryRequest request) {
        var entry = owned(principal, id);
        if (!entry.getGame().getId().equals(request.getGameId())) {
            // Error if trying to change gameId (title)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The game associated with an entry cannot be changed");
        }
        entryMapper.updateEntity(request, entry);
        setPlatform(entry, request.getPlatformId());
        return entryMapper.toDto(save(entry));
    }

    private void setPlatform(Entry entry, Long platformId) {
        if (platformId == null) {
            entry.setPlatform(null);
        } else {
            entry.setPlatform(entry.getGame().getPlatforms().stream()
                    .filter(platform -> platform.getId().equals(platformId))
                    .findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST,
                            "The platform is not available for this game")));
        }
    }

    private Entry save(Entry entry) {
        var unlocked = entry.getAchievementsUnlocked();
        var total = entry.getAchievementsTotal();
        if ((unlocked != null && unlocked < 0) || (total != null && total < 0)
                || (unlocked != null && total != null && unlocked > total)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid achievement counts");
        }

        try {
            var saved = entryRepository.save(entry);
            // Check database constraints before leaving the service transaction
            entryRepository.flush();
            return saved;
        } catch (DataIntegrityViolationException exception) {
            for (Throwable cause = exception; cause != null; cause = cause.getCause()) {
                if (cause instanceof ConstraintViolationException violation) {
                    // Constrait violations management
                    if (isDuplicateGameConstraint(violation.getConstraintName())) {
                        throw new ResponseStatusException(HttpStatus.CONFLICT,
                                "This game is already in your library", exception);
                    }
                }
            }
            throw exception;
        }
    }

    private boolean isDuplicateGameConstraint(String name) {
        if (name == null) {
            return false;
        }
        var normalized = name.replace("\"", "").toLowerCase(Locale.ROOT);
        normalized = normalized.substring(normalized.lastIndexOf('.') + 1);
        return normalized.equals("entries_user_game_unique") || normalized.startsWith("entries_user_game_unique_index_");
    }

    private Game findGame(Long id) {
        if (id == null || id < 1) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "A valid gameId is required");
        }
        return games.findById(id).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.NOT_FOUND, "Game not found"));
    }

    @Transactional
    public void delete(Principal principal, Long id) {
        entryRepository.delete(owned(principal, id));
    }

    // ------------------
    //     Library
    // ------------------
    public List<GamePlatform> getLibraryPlatforms(String username) {
        return entryRepository.findLibraryPlatforms(userService.find(username).getId());
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public LibraryPage searchLibrary(EntrySearchCriteria criteria) {
        var includeAddOns = criteria != null && !criteria.getFilters().isEmpty();
        var userId = prepareSearch(criteria);
        var matchingIds = entryRepository.searchIdsWithCriteria(criteria);
        var matchingSet = new HashSet<>(matchingIds);
        var parents = findLibraryParents(userId);
        var roots = new ArrayList<Long>();
        var addOnsByParent = new HashMap<Long, List<Long>>();

        for (var entryId : matchingIds) {
            var parentId = parents.get(entryId);
            if (parentId == null) {
                roots.add(entryId);
            } else {
                var addOns = addOnsByParent.computeIfAbsent(parentId, key -> new ArrayList<>());
                // A context-only parent takes the position of its highest-ranked matching add-on
                if (addOns.isEmpty() && !matchingSet.contains(parentId)) {
                    roots.add(parentId);
                }
                addOns.add(entryId);
            }
        }

        var page = PageRequest.of(criteria.getPageNumber(), criteria.getPageSize());
        var pageIds = roots.stream().skip(page.getOffset()).limit(page.getPageSize()).toList();
        var ids = new ArrayList<>(pageIds);
        if (includeAddOns) {
            for (var parentId : pageIds) {
                ids.addAll(addOnsByParent.getOrDefault(parentId, List.of()));
            }
        }
        var details = findLibraryDetails(userId, ids);
        var groups = new ArrayList<LibraryGroupDto>();
        for (var id : pageIds) {
            var addOnIds = addOnsByParent.getOrDefault(id, List.of());
            List<EntryDto> addOns = null;
            if (includeAddOns) {
                addOns = addOnIds.stream().map(details::get).toList();
            }
            groups.add(new LibraryGroupDto(details.get(id), matchingSet.contains(id), addOnIds.size(), addOns));
        }
        return new LibraryPage(new PageImpl<>(groups, page, roots.size()));
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public List<EntryDto> getAddOns(Long parentId, EntrySearchCriteria criteria) {
        var userId = prepareSearch(criteria);
        var parents = findLibraryParents(userId);
        var addOnIds = entryRepository.searchIdsWithCriteria(criteria).stream()
                .filter(id -> parentId.equals(parents.get(id)))
                .toList();
        var details = findLibraryDetails(userId, addOnIds);
        return addOnIds.stream().map(details::get).toList();
    }

    private Map<Long, Long> findLibraryParents(Long userId) {
        return entryRepository.findLibraryAddOns(userId).stream()
                .collect(Collectors.toMap(LibraryAddOn::getChildId, LibraryAddOn::getParentId));
    }

    private Map<Long, EntryDto> findLibraryDetails(Long userId, Collection<Long> ids) {
        if (ids.isEmpty()) {
            return Map.of();
        }
        return entryRepository.findByUserIdAndIdIn(userId, ids).stream()
                .collect(Collectors.toMap(Entry::getId, entryMapper::toDto));
    }

}
