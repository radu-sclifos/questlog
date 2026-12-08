import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Navbar } from '../../shared/navbar/navbar';
import { EntryEditorDialog } from '../entry/components/entry-editor-dialog/entry-editor-dialog';
import { GameSuggestion } from '../games/models/game-suggestion';
import { FavoritesEditor } from '../profile/components/favorites-editor/favorites-editor';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './services/auth.service';

describe('Search after signing in', () => {
  const player = { username: 'player', displayName: 'Player' };
  const game: GameSuggestion = { id: 42, name: 'Celeste', coverImageId: null };
  let http: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withXhr(), withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const auth = TestBed.inject(AuthService);

    const session = firstValueFrom(auth.initializeSession());
    http.expectOne('/api/me').flush(null, { status: 401, statusText: 'Unauthorized' });
    await session;

    const login = firstValueFrom(auth.login(player.username, 'test-password'));
    http.expectOne('/api/auth/csrf').flush({ headerName: 'X-CSRF-TOKEN', token: 'test-token' });
    const loginRequest = http.expectOne('/api/auth/login');
    expect(loginRequest.request.headers.get('X-CSRF-TOKEN')).toBe('test-token');
    loginRequest.flush(null, { status: 204, statusText: 'No Content' });
    http.expectOne('/api/me').flush(player);
    await login;

    // RxJS uses intervals for the debounce. Leave Angular's rendering scheduler active.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  it('shows game and user suggestions in global search', async () => {
    const fixture = TestBed.createComponent(Navbar);
    const navbar: HTMLElement = fixture.nativeElement;
    await fixture.whenStable();
    http.expectOne('/api/users/player/profile').flush({ avatarRevision: null });
    const search = navbar.querySelector('app-navbar-search')!;
    const input = search.querySelector<HTMLInputElement>('input[type="search"]')!;

    await typeQuery(fixture, input, 'Cele');
    http.expectOne('/api/games/suggestions?name=Cele&limit=6').flush([game]);
    await fixture.whenStable();
    const gameLink = search.querySelector('a[data-search-result]');
    expect(gameLink?.textContent).toContain('Celeste');
    expect(gameLink?.getAttribute('href')).toBe('/game/42');

    const usersTab = [...search.querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Users',
    )!;
    usersTab.click();
    await typeQuery(fixture, input, 'fri');
    http.expectOne('/api/users/suggestions?name=fri&limit=6').flush([
      { username: 'friend', displayName: 'Friend', avatarRevision: null },
    ]);
    await fixture.whenStable();
    const profileLink = search.querySelector('a[data-search-result]');
    expect(profileLink?.textContent).toContain('Friend');
    expect(profileLink?.getAttribute('href')).toBe('/user/friend');
  });

  it('can select a game from the entry editor suggestions', async () => {
    const fixture = TestBed.createComponent(EntryEditorDialog);
    await fixture.whenStable();
    const dialog = editorDialog(fixture);
    fixture.componentInstance.open();
    await fixture.whenStable();
    const title = dialog.querySelector<HTMLInputElement>('[formControlName="title"]')!;

    await typeQuery(fixture, title, 'Cele');
    http.expectOne('/api/games/suggestions?name=Cele&limit=5').flush([game]);
    await fixture.whenStable();
    dialog.querySelector('app-game-search-result')!.closest('button')!.click();
    http.expectOne('/api/games/42/platforms').flush([]);
    await fixture.whenStable();

    expect(title.value).toBe('Celeste');
    expect(dialog.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
  });

  it('can add a game from the favorites editor suggestions', async () => {
    const fixture = TestBed.createComponent(FavoritesEditor);
    await fixture.whenStable();
    const dialog = editorDialog(fixture);
    fixture.componentInstance.open([]);
    await fixture.whenStable();
    const search = dialog.querySelector<HTMLInputElement>('input[type="search"]')!;

    await typeQuery(fixture, search, 'Cele');
    http.expectOne('/api/games/suggestions?name=Cele&limit=10').flush([game]);
    await fixture.whenStable();
    const suggestion = dialog.querySelector<HTMLButtonElement>('ul button')!;
    expect(suggestion.textContent).toContain('Celeste');
    suggestion.click();
    await fixture.whenStable();

    expect(dialog.querySelector('ol li')?.textContent).toContain('Celeste');
    expect(search.value).toBe('');
  });

  async function typeQuery(
    fixture: ComponentFixture<unknown>,
    input: HTMLInputElement,
    query: string,
  ): Promise<void> {
    input.value = query;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
    vi.advanceTimersByTime(300);
  }

  function editorDialog(fixture: ComponentFixture<unknown>): HTMLDialogElement {
    const root: HTMLElement = fixture.nativeElement;
    const dialog = root.querySelector('dialog')!;
    // jsdom has no native modal top layer.
    Object.defineProperty(dialog, 'showModal', { value: () => (dialog.open = true) });
    return dialog;
  }
});
