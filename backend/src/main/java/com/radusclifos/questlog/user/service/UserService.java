package com.radusclifos.questlog.user.service;

import com.radusclifos.questlog.game.dto.GamePlatform;
import com.radusclifos.questlog.game.repository.PlatformRepository;
import com.radusclifos.questlog.user.User;
import com.radusclifos.questlog.user.dto.*;
import com.radusclifos.questlog.user.repository.UserRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.Principal;
import java.util.List;

@Service
@Transactional(readOnly = true)
public class UserService {

    private final UserRepository users;
    private final PasswordEncoder passwordEncoder;
    private final PlatformRepository platforms;

    @Autowired
    public UserService(UserRepository users, PasswordEncoder passwordEncoder, PlatformRepository platforms) {
        this.platforms = platforms;
        this.users = users;
        this.passwordEncoder = passwordEncoder;
    }

    public User current(Principal principal) {
        if (principal == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        return users.findByUsername(principal.getName()).filter(User::isEnabled)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    }

    public CurrentUserResponse me(Principal principal) {
        return new CurrentUserResponse(current(principal));
    }

    public List<GamePlatform> preferencePlatforms() {
        return platforms.findAllByOrderByNameAsc();
    }

    @Transactional
    public void savePreferences(Principal principal, EntryPreferences preferences) {
        User user = current(principal);
        List<Long> ids = preferences.platformIds();
        // Counting catalog rows also rejects duplicate IDs.
        if (!ids.isEmpty() && platforms.countByIdIn(ids) != ids.size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid platform list");
        }
        user.setEntryDefaults(preferences.status(), preferences.ownership(), ids);
    }

    public User find(String username) {
        return users.findByUsername(username).filter(User::isEnabled)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found"));
    }

    public List<UserSuggestion> suggestions(String name, int limit) {
        if (name.strip().length() < 3 || name.length() > 200 || limit < 1 || limit > 20) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use 3–200 characters and a limit from 1 to 20");
        }
        return users.suggestions(name.strip(), PageRequest.of(0, limit));
    }

    @Transactional
    public CurrentUserResponse update(Principal principal, UpdateProfileRequest request) {
        User user = current(principal);
        user.rename(request.getDisplayName());
        user.describe(request.getBio());
        return new CurrentUserResponse(user);
    }

    @Transactional
    public void changePassword(Principal principal, ChangePasswordRequest request) {
        User user = current(principal);
        String currentPassword = request.getCurrentPassword();
        String newPassword = request.getNewPassword();

        if (currentPassword == null || currentPassword.isEmpty() || newPassword == null
                || newPassword.length() > 72 || newPassword.codePointCount(0, newPassword.length()) < 6
                || newPassword.getBytes(StandardCharsets.UTF_8).length > 72
                || newPassword.indexOf('\r') >= 0 || newPassword.indexOf('\n') >= 0
                || newPassword.equals(currentPassword)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }

        String currentHash = user.getPasswordHash();
        if (currentPassword.length() > 72 || currentPassword.getBytes(StandardCharsets.UTF_8).length > 72
                || !passwordEncoder.matches(currentPassword, currentHash)) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT);
        }

        if (users.replacePasswordHash(user.getId(), currentHash, passwordEncoder.encode(newPassword)) == 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
    }

}
