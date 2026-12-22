package com.radusclifos.questlog.user;

import com.radusclifos.questlog.entry.EntryOwnership;
import com.radusclifos.questlog.entry.EntryStatus;
import com.radusclifos.questlog.shared.search.SearchIgnore;
import io.micrometer.common.util.StringUtils;
import jakarta.persistence.*;
import lombok.AccessLevel;
import lombok.Getter;
import lombok.NoArgsConstructor;
import org.hibernate.annotations.DynamicUpdate;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

@Entity
@DynamicUpdate
@Table(name = "users")
@Getter
@NoArgsConstructor(access = AccessLevel.PROTECTED)
public class User {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, unique = true, length = 40)
    private String username;

    @Column(nullable = false, length = 100)
    private String displayName;

    @Column(length = 300)
    private String bio;

    @Column(nullable = false)
    @SearchIgnore
    private String passwordHash;

    @Column(nullable = false)
    private boolean enabled;

    @Column(nullable = false)
    private Instant createdAt = Instant.now();

    @SearchIgnore
    @Enumerated(EnumType.STRING)
    @Column(length = 30)
    private EntryStatus defaultStatus;

    @SearchIgnore
    @Enumerated(EnumType.STRING)
    @Column(length = 30)
    private EntryOwnership defaultOwnership;

    @SearchIgnore
    @ElementCollection
    @CollectionTable(name = "user_platform_preferences", joinColumns = @JoinColumn(name = "user_id"))
    @OrderColumn(name = "priority")
    @Column(name = "platform_id", nullable = false)
    private List<Long> preferredPlatformIds = new ArrayList<>();

    public void setEntryDefaults(EntryStatus status, EntryOwnership ownership, List<Long> platformIds) {
        defaultStatus = status;
        defaultOwnership = ownership;
        preferredPlatformIds.clear();
        preferredPlatformIds.addAll(platformIds);
    }

    public User(String username, String displayName, String passwordHash) {
        this.username = username;
        this.displayName = displayName;
        this.passwordHash = passwordHash;
        this.enabled = true;
    }

    public void rename(String displayName) {
        this.displayName = displayName.strip();
    }

    public void disable() {
        this.enabled = false;
    }

    public void describe(String bio) {
        if (StringUtils.isBlank(bio)) {
            this.bio = null;
        } else {
            this.bio = bio.strip();
        }
    }

}
