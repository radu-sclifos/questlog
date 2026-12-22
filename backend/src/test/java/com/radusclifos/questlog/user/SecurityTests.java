package com.radusclifos.questlog.user;

import com.radusclifos.questlog.auth.controller.AuthController;
import com.radusclifos.questlog.company.controller.CompanyController;
import com.radusclifos.questlog.company.repository.CompanyRepository;
import com.radusclifos.questlog.company.service.CompanyService;
import com.radusclifos.questlog.config.SecurityConfig;
import com.radusclifos.questlog.entry.service.EntryService;
import com.radusclifos.questlog.game.controller.GameController;
import com.radusclifos.questlog.game.repository.PlatformRepository;
import com.radusclifos.questlog.game.service.GameService;
import com.radusclifos.questlog.user.controller.CurrentUserController;
import com.radusclifos.questlog.user.controller.UserController;
import com.radusclifos.questlog.user.dto.PublicProfileDto;
import com.radusclifos.questlog.user.repository.UserRepository;
import com.radusclifos.questlog.user.service.AvatarService;
import com.radusclifos.questlog.user.service.ProfileService;
import com.radusclifos.questlog.user.service.UserService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.mock.web.MockServletContext;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.support.TestPropertySourceUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.support.AnnotationConfigWebApplicationContext;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import java.util.Optional;

import static org.hamcrest.Matchers.matchesPattern;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class SecurityTests {

    AnnotationConfigWebApplicationContext context;

    MockMvc mvc;

    UserRepository users;

    @Configuration
    @EnableWebMvc
    @EnableWebSecurity
    @Import({SecurityConfig.class, AuthController.class, UserController.class, CurrentUserController.class,
            GameController.class, CompanyController.class,
            UserService.class, com.radusclifos.questlog.entry.controller.EntryController.class})
    static class Config {
        @Bean
        PlatformRepository platforms() {
            return mock(PlatformRepository.class);
        }

        @Bean
        GameService games() {
            return mock(GameService.class);
        }

        @Bean
        CompanyService companies() {
            return mock(CompanyService.class);
        }

        @Bean
        CompanyRepository companyRepository() {
            return mock(CompanyRepository.class);
        }

        @Bean
        ProfileService profiles() {
            return mock(ProfileService.class);
        }

        @Bean
        AvatarService avatars() {
            return mock(AvatarService.class);
        }

        @Bean
        UserRepository users() {
            return mock(UserRepository.class);
        }

        @Bean
        com.radusclifos.questlog.entry.repository.EntryRepository entryRepository() {
            var repository = mock(com.radusclifos.questlog.entry.repository.EntryRepository.class);
            com.radusclifos.questlog.shared.search.SearchTestSupport.configure(repository);
            return repository;
        }

        @Bean
        EntryService entries(com.radusclifos.questlog.entry.repository.EntryRepository repository, UserService users) {
            return new EntryService(repository, org.mapstruct.factory.Mappers.getMapper(com.radusclifos.questlog.entry.mapper.EntryMapper.class), users, mock(com.radusclifos.questlog.game.repository.GameRepository.class));
        }
    }

    @BeforeEach
    void setup() {
        context = new AnnotationConfigWebApplicationContext();
        context.setServletContext(new MockServletContext());
        TestPropertySourceUtils.addInlinedPropertiesToEnvironment(context,
                "questlog.public-read-rate-limit.profile-requests=1",
                "questlog.public-read-rate-limit.csrf-requests=1",
                "questlog.public-read-rate-limit.trusted-proxy-address=192.0.2.10");
        context.register(Config.class);
        context.refresh();
        users = context.getBean(UserRepository.class);
        when(context.getBean(com.radusclifos.questlog.entry.repository.EntryRepository.class)
                .searchWithCriteria(any(com.radusclifos.questlog.shared.search.SearchCriteria.class)))
                .thenReturn(org.springframework.data.domain.Page.empty());
        var encoder = context.getBean(PasswordEncoder.class);
        when(users.findByUsername("alice")).thenReturn(Optional.of(new User("alice", "Alice", encoder.encode("a-long-password"))));
        org.springframework.test.util.ReflectionTestUtils.setField(users.findByUsername("alice").orElseThrow(), "id", 10L);
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
    }

    @AfterEach
    void close() {
        context.close();
    }

    @Test
    void anonymousReadsAreDenied() throws Exception {
        mvc.perform(get("/me")).andExpect(status().isUnauthorized());
        mvc.perform(get("/users/alice/entries")).andExpect(status().isUnauthorized());
        mvc.perform(get("/entries")).andExpect(status().isUnauthorized());
    }

    @Test
    void publicProfileQuotaIsSharedAcrossUsernamesAndStopsBeforeTheController() throws Exception {
        var profiles = context.getBean(ProfileService.class);
        when(profiles.profile(anyString())).thenReturn(new PublicProfileDto());

        mvc.perform(get("/api/users/alice/profile").contextPath("/api")).andExpect(status().isOk());
        mvc.perform(get("/api/users/bob/profile").contextPath("/api"))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", matchesPattern("[1-9]|[1-5][0-9]|60")))
                .andExpect(header().string("Cache-Control", "no-store"));
        verify(profiles, never()).profile("bob");

        mvc.perform(get("/api/users/bob/profile").contextPath("/api").with(request -> {
            request.setRemoteAddr("192.0.2.2");
            return request;
        })).andExpect(status().isOk());
        mvc.perform(get("/api/auth/csrf").contextPath("/api")).andExpect(status().isOk());
        var throttled = mvc.perform(get("/api/auth/csrf").contextPath("/api"))
                .andExpect(status().isTooManyRequests()).andReturn();
        Assertions.assertNull(throttled.getRequest().getSession(false));
    }

    @Test
    void trustedProxyVisitorsGetIndependentQuotasAndDirectClientsCannotPickTheirQuota() throws Exception {
        var profiles = context.getBean(ProfileService.class);
        when(profiles.profile(anyString())).thenReturn(new PublicProfileDto());
        var path = "/api/users/alice/profile";
        RequestPostProcessor proxy = request -> {
            request.setRemoteAddr("192.0.2.10");
            return request;
        };

        mvc.perform(get(path).contextPath("/api").with(proxy).header("CF-Connecting-IP", "198.51.100.1"))
                .andExpect(status().isOk());
        mvc.perform(get(path).contextPath("/api").with(proxy).header("CF-Connecting-IP", "198.51.100.2"))
                .andExpect(status().isOk());
        mvc.perform(get(path).contextPath("/api").with(proxy).header("CF-Connecting-IP", "198.51.100.1"))
                .andExpect(status().isTooManyRequests());
        mvc.perform(get(path).contextPath("/api").header("CF-Connecting-IP", "198.51.100.1"))
                .andExpect(status().isOk());
        mvc.perform(get(path).contextPath("/api").header("CF-Connecting-IP", "198.51.100.3"))
                .andExpect(status().isTooManyRequests());
    }

    @Test
    void catalogAndUserDiscoveryRequireAuthenticationUnderTheApiContextPath() throws Exception {
        for (String path : new String[]{"/games/1", "/games/1/platforms", "/games/suggestions",
                "/companies/1", "/companies/1/games", "/users/suggestions", "/users/alice"}) {
            mvc.perform(get("/api" + path).contextPath("/api")).andExpect(status().isUnauthorized());
        }
        mvc.perform(get("/api/other").contextPath("/api")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/auth/login").contextPath("/api")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/auth/csrf").contextPath("/api").with(csrf())).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/auth/logout").contextPath("/api").with(csrf())).andExpect(status().isUnauthorized());
    }

    @Test
    void catalogSearchRequiresAuthenticationAndCsrf() throws Exception {
        mvc.perform(post("/api/games/search").contextPath("/api").with(csrf())
                        .contentType("application/json").content("{}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(post("/api/games/search").contextPath("/api").with(user("alice"))
                        .contentType("application/json").content("{}"))
                .andExpect(status().isForbidden());
        mvc.perform(post("/api/games/search").contextPath("/api").with(user("alice")).with(csrf())
                        .contentType("application/json").content("{}"))
                .andExpect(status().isOk());
    }

    @Test
    void anonymousVisitorsCanReadPublicProfilesAndAvatarsUnderTheApiContextPath() throws Exception {
        var profile = new PublicProfileDto();
        profile.setUsername("alice");
        when(context.getBean(ProfileService.class).profile("alice")).thenReturn(profile);
        when(context.getBean(AvatarService.class).get("alice")).thenReturn(new UserAvatar(10L, new byte[]{1, 2}));

        mvc.perform(get("/api/users/alice/profile").contextPath("/api"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.username").value("alice"));
        mvc.perform(get("/api/users/alice/avatar").contextPath("/api")).andExpect(status().isOk());
    }

    @Test
    void anonymousVisitorsCanReadSelectedLibrary() throws Exception {
        var repository = context.getBean(com.radusclifos.questlog.entry.repository.EntryRepository.class);
        when(repository.searchWithCriteria(any(com.radusclifos.questlog.shared.search.SearchCriteria.class)))
                .thenReturn(new org.springframework.data.domain.PageImpl<>(java.util.List.of(new com.radusclifos.questlog.entry.Entry(new com.radusclifos.questlog.game.Game("Celeste", null))), org.springframework.data.domain.PageRequest.of(0, 100), 1));
        mvc.perform(post("/entries/search").contentType("application/json").content("{\"username\":\"alice\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].game.name").value("Celeste"));
    }

    @Test
    void selectedLibraryDoesNotDependOnViewerIdentity() throws Exception {
        mvc.perform(post("/entries/search").with(user("bob")).contentType("application/json").content("{\"username\":\"alice\"}"))
                .andExpect(status().isOk());
        verify(users, never()).findByUsername("bob");
    }

    @Test
    void validatesSelectedUsername() throws Exception {
        mvc.perform(post("/entries/search").contentType("application/json").content("{\"username\":\"missing\"}"))
                .andExpect(status().isNotFound());
        mvc.perform(post("/entries/search").contentType("application/json").content("{\"username\":\"\"}"))
                .andExpect(status().isBadRequest());
        var disabled = new User("disabled", "Disabled", "hash");
        disabled.disable();
        when(users.findByUsername("disabled")).thenReturn(Optional.of(disabled));
        mvc.perform(post("/entries/search").contentType("application/json").content("{\"username\":\"disabled\"}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void anonymousWritesAndItemReadsRemainProtected() throws Exception {
        mvc.perform(get("/entries/1")).andExpect(status().isUnauthorized());
        mvc.perform(post("/entries").with(csrf()).param("username", "alice")
                        .contentType("application/json").content("{\"title\":\"Celeste\"}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(put("/entries/1").with(csrf()).param("username", "alice")
                        .contentType("application/json").content("{\"title\":\"Celeste\"}"))
                .andExpect(status().isUnauthorized());
        mvc.perform(delete("/entries/1").with(csrf()).param("username", "alice"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void usernameParameterDoesNotAllowModifyingAnotherUsersEntry() throws Exception {
        var alice = users.findByUsername("alice").orElseThrow();
        org.springframework.test.util.ReflectionTestUtils.setField(alice, "id", 10L);
        mvc.perform(delete("/entries/99").with(user("alice")).with(csrf()).param("username", "bob"))
                .andExpect(status().isNotFound());
        var repository = context.getBean(com.radusclifos.questlog.entry.repository.EntryRepository.class);
        verify(repository).findByIdAndUserId(99L, 10L);
        verify(repository, never()).delete(any(com.radusclifos.questlog.entry.Entry.class));
    }

    @Test
    void usernameIsRequiredEvenForAuthenticatedViewer() throws Exception {
        mvc.perform(post("/entries/search").with(user("alice")).contentType("application/json").content("{}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void anonymousJsonSearchNeedsNoCsrfAndUsesSelectedLibrary() throws Exception {
        mvc.perform(post("/entries/search").contentType("application/json").content("{\"username\":\"alice\"}"))
                .andExpect(status().isOk());
        mvc.perform(post("/entries/search").with(user("bob")).contentType("application/json").content("{\"username\":\"alice\"}"))
                .andExpect(status().isOk());
        verify(users, never()).findByUsername("bob");
    }

    @Test
    void jsonSearchDoesNotExposeOtherWriteRoutes() throws Exception {
        mvc.perform(post("/entries").contentType("application/json").content("{\"title\":\"Game\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(put("/entries/1").contentType("application/json").content("{\"title\":\"Game\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(delete("/entries/1")).andExpect(status().isForbidden());
        mvc.perform(post("/entries/search").contentType("application/json").content("{\"username\":\"missing\"}"))
                .andExpect(status().isNotFound());
        var disabled = new User("disabled-search", "Disabled", "hash");
        disabled.disable();
        when(users.findByUsername("disabled-search")).thenReturn(Optional.of(disabled));
        mvc.perform(post("/entries/search").contentType("application/json").content("{\"username\":\"disabled-search\"}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void oldSearchRoutesAreRemoved() throws Exception {
        mvc.perform(get("/entries").with(user("alice"))).andExpect(status().isMethodNotAllowed());
        mvc.perform(post("/users/alice/entries/search").with(user("alice")).with(csrf())
                        .contentType("application/json").content("{}"))
                .andExpect(status().isNotFound());
    }

    @Test
    void csrfIsRequiredForLoginAndProfileWrites() throws Exception {
        mvc.perform(post("/auth/login").param("username", "alice").param("password", "a-long-password")).andExpect(status().isForbidden());
        mvc.perform(patch("/me").with(user("alice")).contentType("application/json").content("{\"displayName\":\"Changed\"}"))
                .andExpect(status().isForbidden());
        mvc.perform(get("/auth/csrf")).andExpect(status().isOk()).andExpect(jsonPath("$.token").isNotEmpty());
    }

    @Test
    void loginCreatesSessionAndLogoutInvalidatesIt() throws Exception {
        var result = mvc.perform(post("/auth/login").with(csrf()).param("username", "alice").param("password", "a-long-password"))
                .andExpect(status().isNoContent()).andReturn();
        var session = (MockHttpSession) result.getRequest().getSession(false);
        mvc.perform(get("/me").session(session)).andExpect(status().isOk()).andExpect(jsonPath("$.username").value("alice"))
                .andExpect(jsonPath("$.passwordHash").doesNotExist());
        mvc.perform(post("/auth/logout").session(session)).andExpect(status().isForbidden());
        mvc.perform(post("/auth/logout").session(session).with(csrf())).andExpect(status().isNoContent());
        Assertions.assertTrue(session.isInvalid());
    }

    @Test
    void passwordChangeRequiresAuthenticationAndCsrfAndRejectsInvalidPasswords() throws Exception {
        var path = "/api/me/password";
        var validBody = """
                {"currentPassword":"a-long-password","newPassword":"a-different-password"}
                """;
        mvc.perform(put(path).contextPath("/api").with(csrf())
                        .contentType("application/json").content(validBody))
                .andExpect(status().isUnauthorized());
        mvc.perform(put(path).contextPath("/api").with(user("alice"))
                        .contentType("application/json").content(validBody))
                .andExpect(status().isForbidden());
        mvc.perform(put(path).contextPath("/api").with(user("alice")).with(csrf())
                        .contentType("application/json").content(validBody.replace("a-long-password", "wrong")))
                .andExpect(status().isUnprocessableContent());
        mvc.perform(put(path).contextPath("/api").with(user("alice")).with(csrf())
                        .contentType("application/json").content(validBody.replace("a-different-password", "short")))
                .andExpect(status().isBadRequest());
        mvc.perform(put(path).contextPath("/api").with(user("alice")).with(csrf())
                        .contentType("application/json").content(validBody.replace("a-different-password", "中".repeat(25))))
                .andExpect(status().isBadRequest());
        verify(users, never()).replacePasswordHash(anyLong(), anyString(), anyString());
    }

    @ParameterizedTest
    @ValueSource(ints = {6, 24})
    void passwordChangeReplacesOnlyTheVerifiedHash(int passwordLength) throws Exception {
        var alice = users.findByUsername("alice").orElseThrow();
        String currentHash = alice.getPasswordHash();
        var encoder = context.getBean(PasswordEncoder.class);
        String newPassword = "中".repeat(passwordLength);
        when(users.replacePasswordHash(eq(10L), eq(currentHash), argThat(hash -> encoder.matches(newPassword, hash))))
                .thenReturn(1, 0);

        var change = put("/api/me/password").contextPath("/api").with(user("alice")).with(csrf())
                .contentType("application/json").content("""
                        {"currentPassword":"a-long-password","newPassword":"%s"}
                        """.formatted(newPassword));
        mvc.perform(change).andExpect(status().isNoContent());
        mvc.perform(change).andExpect(status().isConflict());
    }

    @Test
    void disabledAccountsLoseExistingSessionAccess() throws Exception {
        for (String path : new String[]{"/games/1", "/companies/1", "/users/suggestions", "/me"}) {
            var alice = new User("alice", "Alice", context.getBean(PasswordEncoder.class).encode("a-long-password"));
            when(users.findByUsername("alice")).thenReturn(Optional.of(alice));
            var result = mvc.perform(post("/auth/login").with(csrf()).param("username", "alice")
                            .param("password", "a-long-password"))
                    .andExpect(status().isNoContent()).andReturn();
            var session = (MockHttpSession) result.getRequest().getSession(false);
            mvc.perform(get(path).param("name", "alice").session(session)).andExpect(status().isOk());
            alice.disable();
            mvc.perform(get(path).param("name", "alice").session(session)).andExpect(status().isUnauthorized());
            Assertions.assertTrue(session.isInvalid());
        }
    }

    @Test
    void badCredentialsAreRejected() throws Exception {
        mvc.perform(post("/auth/login").with(csrf()).param("username", "alice").param("password", "wrong"))
                .andExpect(status().isUnauthorized());
    }

}
