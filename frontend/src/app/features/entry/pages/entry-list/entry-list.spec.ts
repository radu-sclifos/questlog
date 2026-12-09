import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../auth/services/auth.service';
import { ProfileService } from '../../../profile/services/profile.service';
import { EntryDeleteDialog } from '../../components/entry-delete-dialog/entry-delete-dialog';
import { EntryStatus } from '../../models/entry';
import { LibraryPage } from '../../models/library-page';
import { EntryList } from './entry-list';

function libraryPage(page: number, totalPages: number, id: number): LibraryPage {
  return {
    page,
    size: 25,
    totalPages,
    totalElements: totalPages,
    items: [{
      entry: {
        id,
        game: { id, name: `Game ${id}`, coverImageId: 'cover-id' },
        platform: null,
        score: null,
        notes: null,
        status: EntryStatus.PLAYING,
        ownership: null,
        playtime: null,
        achievementsUnlocked: null,
        achievementsTotal: null,
      },
      entryMatches: true,
      addOnCount: 0,
      addOns: null,
    }],
  };
}

async function openLibrary() {
  let intersect = () => {};
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) {
      intersect = () => callback([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
    }

    observe() {}
    disconnect() {}
  });
  TestBed.configureTestingModule({
    providers: [
      provideRouter([{ path: 'list/:username', component: EntryList }]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthService, useValue: { user: () => null } },
      { provide: ProfileService, useValue: { get: () => of({ displayName: 'Player' }) } },
    ],
  });
  const harness = await RouterTestingHarness.create('/list/player');
  const http = TestBed.inject(HttpTestingController);
  const root = harness.routeNativeElement!;
  return {
    harness,
    http,
    root,
    intersect: () => intersect(),
    requestPage: (pageNumber: number) => http.expectOne((request) =>
      request.url === '/api/entries/library/search' && request.body.pageNumber === pageNumber,
    ),
  };
}

describe('EntryList infinite scroll', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('appends a page once and keeps the existing cards expanded', async () => {
    const { harness, http, root, intersect, requestPage } = await openLibrary();
    const first = requestPage(0);
    expect(first.request.body.pageSize).toBe(25);
    first.flush(libraryPage(0, 2, 1));
    await harness.fixture.whenStable();

    const card = root.querySelector('app-entry-card')!;
    card.querySelector<HTMLButtonElement>('.entry-card__toggle button')!.click();
    intersect();
    intersect();
    requestPage(1).flush(libraryPage(1, 2, 2));
    await harness.fixture.whenStable();

    expect(root.querySelectorAll('app-entry-card')).toHaveLength(2);
    expect(root.querySelector('app-entry-card')).toBe(card);
    expect(card.querySelector<HTMLElement>('#entry-details-1')?.hidden).toBe(false);
    expect(card.querySelector('img')?.getAttribute('loading')).toBe('lazy');
    expect(root.textContent).not.toContain('Load more games');
    intersect();
    http.verify();
  });

  it('restarts on a filter change and cancels the previous page request', async () => {
    const { harness, http, root, intersect, requestPage } = await openLibrary();
    requestPage(0).flush(libraryPage(0, 2, 1));
    await harness.fixture.whenStable();
    intersect();
    const pending = requestPage(1);

    const status = root.querySelector<HTMLSelectElement>('app-entry-list-header select[formControlName="status"]')!;
    status.value = EntryStatus.PLAYING;
    status.dispatchEvent(new Event('change', { bubbles: true }));
    await harness.fixture.whenStable();
    const filtered = requestPage(0);
    expect(pending.cancelled).toBe(true);
    expect(filtered.request.body.filters).toEqual([
      { field: 'status', operator: 'EQUAL', value: EntryStatus.PLAYING },
    ]);
    filtered.flush(libraryPage(0, 1, 3));
    await harness.fixture.whenStable();

    expect(root.querySelectorAll('app-entry-card')).toHaveLength(1);
    expect(root.querySelector('#entry-details-3')).toBeTruthy();
    http.verify();
  });

  it('keeps loaded cards on error and retries the failed page on demand', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { harness, http, root, intersect, requestPage } = await openLibrary();
    requestPage(0).flush(libraryPage(0, 2, 1));
    await harness.fixture.whenStable();
    intersect();
    requestPage(1).flush(null, { status: 500, statusText: 'Server error' });
    await harness.fixture.whenStable();

    intersect();
    http.expectNone('/api/entries/library/search');
    expect(root.querySelectorAll('app-entry-card')).toHaveLength(1);
    expect(root.textContent).toContain('Unable to load more games.');
    const retry = [...root.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Retry');
    retry!.click();
    requestPage(1).flush(libraryPage(1, 2, 2));
    await harness.fixture.whenStable();
    expect(root.querySelectorAll('app-entry-card')).toHaveLength(2);
    http.verify();
  });

  it('refreshes the loaded range after deletion and stops at the new last page', async () => {
    const { harness, http, root, intersect, requestPage } = await openLibrary();
    requestPage(0).flush(libraryPage(0, 3, 1));
    await harness.fixture.whenStable();
    intersect();
    requestPage(1).flush(libraryPage(1, 3, 2));
    await harness.fixture.whenStable();
    intersect();
    const lastPage = libraryPage(2, 3, 3);
    requestPage(2).flush(lastPage);
    await harness.fixture.whenStable();

    const dialog: EntryDeleteDialog = harness.routeDebugElement!
      .query(By.directive(EntryDeleteDialog)).componentInstance;
    dialog.deletedEntry.emit(lastPage.items[0].entry);
    requestPage(0).flush(libraryPage(0, 2, 1));
    requestPage(1).flush(libraryPage(1, 2, 2));
    await harness.fixture.whenStable();

    expect(root.querySelectorAll('app-entry-card')).toHaveLength(2);
    expect(root.querySelector('#entry-details-3')).toBeNull();
    http.verify();
  });
});
