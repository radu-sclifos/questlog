package com.radusclifos.questlog.user.dto;

import com.radusclifos.questlog.user.User;
import lombok.Getter;

import java.util.List;

@Getter
public class CurrentUserResponse extends UserResponse {

    private final EntryPreferences preferences;

    public CurrentUserResponse(User user) {
        super(user.getUsername(), user.getDisplayName());
        preferences = new EntryPreferences(user.getDefaultStatus(), user.getDefaultOwnership(),
                List.copyOf(user.getPreferredPlatformIds()));
    }
}
