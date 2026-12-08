import { ViewportScroller } from '@angular/common';
import { Component, signal, ChangeDetectionStrategy } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { filter, firstValueFrom, of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from './app.routes';
import { Login } from './features/auth/pages/login/login';
import { AuthService, UserProfile } from './features/auth/services/auth.service';
import { ProfileSettings } from './features/profile/pages/profile-settings/profile-settings';
import { ProfileService } from './features/profile/services/profile.service';

@Component({ changeDetection: ChangeDetectionStrategy.Eager, template: '' })
class Page {}

describe('Route access and login redirects', () => {
  const player = { username: 'player', displayName: 'Player' };
  const updateProfile = vi.fn((displayName: string, _bio: string | null) => of({ ...player, displayName }));
  const changePassword = vi.fn((_currentPassword: string, _newPassword: string) => of(undefined));
  let user: ReturnType<typeof signal<UserProfile | null>>;
  let router: Router;
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    user = signal<UserProfile | null>(null);
    const testRoutes = routes.map((route) =>
      route.loadComponent && route.path !== 'login' && route.path !== 'settings/profile'
        ? { ...route, loadComponent: () => Promise.resolve(Page) }
        : route,
    );
    updateProfile.mockClear();
    changePassword.mockClear();

    TestBed.configureTestingModule({
      providers: [
        provideRouter(testRoutes),
        { provide: ViewportScroller, useValue: { scrollToPosition: vi.fn() } },
        {
          provide: ProfileService,
          useValue: { get: () => of({ ...player, bio: null, avatarRevision: null }) },
        },
        {
          provide: AuthService,
          useValue: {
            user,
            updateProfile,
            changePassword,
            sessionUnavailable: signal(false),
            login: () => {
              user.set(player);
              return of(player);
            },
          },
        },
      ],
    });
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
  });

  it.each(['/game/42', '/company/17?tab=roles#games', '/settings/profile?section=security'])(
    'returns a guest to %s after signing in',
    async (url) => {
      await harness.navigateByUrl(url, Login);
      expect(router.parseUrl(router.url).queryParamMap.get('returnUrl')).toBe(url);

      await signIn();

      expect(router.url).toBe(url);
    },
  );

  it.each(['/game/42', '/company/17'])('opens %s directly for signed-in users', async (url) => {
    user.set(player);
    await harness.navigateByUrl(url, Page);
    expect(router.url).toBe(url);
  });

  it('requires a matching confirmation before changing the password and clears the form on success', async () => {
    user.set(player);
    await harness.navigateByUrl('/settings/profile?section=security', ProfileSettings);
    const page = harness.routeNativeElement!;
    const current = page.querySelector<HTMLInputElement>('#current-password')!;
    const next = page.querySelector<HTMLInputElement>('#new-password')!;
    const confirmation = page.querySelector<HTMLInputElement>('#confirm-password')!;
    const submit = () => {
      current.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      harness.detectChanges();
    };
    for (const [input, value] of [[current, 'original-test-password'], [next, 'new-pw'],
      [confirmation, 'different-test-password']] as const) {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    submit();
    expect(changePassword).not.toHaveBeenCalled();
    expect(page.textContent).toContain('The new passwords do not match.');

    confirmation.value = next.value;
    confirmation.dispatchEvent(new Event('input', { bubbles: true }));
    submit();
    expect(changePassword).toHaveBeenCalledExactlyOnceWith('original-test-password', 'new-pw');
    expect([current.value, next.value, confirmation.value]).toEqual(['', '', '']);
  });

  it('keeps profile edits while switching settings sections and returns to the signed-in profile', async () => {
    user.set(player);
    await harness.navigateByUrl('/settings/profile', ProfileSettings);
    const page = harness.routeNativeElement!;
    const general = page.querySelector('section')!;
    const bio = page.querySelector<HTMLTextAreaElement>('#profile-bio')!;
    expect(general.classList.contains('hidden')).toBe(false);
    bio.value = '  RPG player  ';
    bio.dispatchEvent(new Event('input', { bubbles: true }));

    await harness.navigateByUrl('/settings/profile?section=security', ProfileSettings);
    expect(general.classList.contains('hidden')).toBe(true);
    expect(page.textContent).toContain('Change password');

    await harness.navigateByUrl('/settings/profile', ProfileSettings);
    expect(general.classList.contains('hidden')).toBe(false);
    expect(bio.value).toBe('  RPG player  ');
    bio.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(updateProfile).toHaveBeenCalledWith('Player', 'RPG player');

    const back = [...page.querySelectorAll('a')].find(link => link.textContent?.includes('Back to profile'))!;
    expect(back.getAttribute('href')).toBe('/user/player');
  });

  it.each(['/list/friend', '/user/friend'])('keeps %s public and accepts it after login', async (url) => {
    await harness.navigateByUrl(url, Page);
    expect(router.url).toBe(url);

    await harness.navigateByUrl(`/login?returnUrl=${encodeURIComponent(url)}`, Login);
    await signIn();
    expect(router.url).toBe(url);
  });

  it.each(['', 'https://example.com/game/42', '//example.com/game/42', '/game/0',
    '/company/invalid', '/game/42/extra', '/login'])(
    'opens the signed-in user’s library for an unusable return URL (%s)',
    async (url) => {
      const loginUrl = url ? `/login?returnUrl=${encodeURIComponent(url)}` : '/login';
      await harness.navigateByUrl(loginUrl, Login);

      await signIn();

      expect(router.url).toBe('/list/player');
    },
  );

  function signIn(): Promise<NavigationEnd> {
    const form = harness.routeNativeElement!.querySelector('form')!;
    for (const [id, value] of [['username', 'player'], ['password', 'test-password']]) {
      const input = form.querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const navigation = firstValueFrom(router.events.pipe(filter((event) => event instanceof NavigationEnd)));
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    return navigation;
  }
});
