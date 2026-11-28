import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { filter, firstValueFrom, of } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';
import { routes } from './app.routes';
import { Login } from './features/auth/pages/login/login';
import { AuthService, UserProfile } from './features/auth/services/auth.service';

@Component({ template: '' })
class Page {}

describe('Catalog route access and login redirects', () => {
  const player = { username: 'player', displayName: 'Player' };
  let user: ReturnType<typeof signal<UserProfile | null>>;
  let router: Router;
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    user = signal<UserProfile | null>(null);
    const testRoutes = routes.map((route) =>
      route.loadComponent && route.path !== 'login'
        ? { ...route, loadComponent: () => Promise.resolve(Page) }
        : route,
    );

    TestBed.configureTestingModule({
      providers: [
        provideRouter(testRoutes),
        {
          provide: AuthService,
          useValue: {
            user,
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

  it.each(['/game/42', '/company/17?tab=roles#games'])(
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
