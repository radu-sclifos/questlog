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
import { EntryEditorDialog } from '../../components/entry-editor-dialog/entry-editor-dialog';
import { EntryStatus } from '../../models/entry';
import { LibraryPage } from '../../models/library-page';
import { EntryList } from './entry-list';

function libraryPage(page: number, totalPages: number, id: number): LibraryPage {
  return {
    page,
    size: 25,
    totalPages,
    totalElements: (totalPages - 1) * 25 + 1,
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
        amountSpent: null,
        achievementsTotal: null,
      },
      entryMatches: true,
      addOnCount: 0,
      addOns: null,
    }],
  };
}

function completePage(page: number, size: number, totalElements: number): LibraryPage {
  const offset = page * size;
  return {
    page,
    size,
    totalPages: Math.ceil(totalElements / size),
    totalElements,
    items: Array.from({ length: Math.min(size, totalElements - offset) }, (_, index) =>
      libraryPage(0, 1, offset + index + 1).items[0],
    ),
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
    requestPage: (pageNumber: number, pageSize = 25) => http.expectOne((request) =>
      request.url === '/api/entries/library/search' && request.body.pageNumber === pageNumber &&
      request.body.pageSize === pageSize,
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

    const search = root.querySelector<HTMLInputElement>('input[formControlName="search"]')!;
    search.value = '  hollow knigt  ';
    search.dispatchEvent(new Event('input'));
    const status = root.querySelector('app-entry-list-header app-select[formControlName="status"]')!;
    status.querySelector('button')!.click();
    [...status.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Playing')!.click();
    await harness.fixture.whenStable();
    const filtered = requestPage(0);
    expect(pending.cancelled).toBe(true);
    expect(filtered.request.body.filters).toEqual([
      { field: 'game.name', operator: 'GAME_TITLE_MATCH', value: 'hollow knigt' },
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

  it('refreshes three loaded pages in one request and anchors the remaining cards after deletion', async () => {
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

    vi.spyOn(window, 'scrollY', 'get').mockReturnValue(800);
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    const anchor = root.querySelector<HTMLElement>('[data-library-entry-id="2"]')!;
    vi.spyOn(root.querySelector<HTMLElement>('[data-library-entry-id="1"]')!, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, -200, 300, 100));
    vi.spyOn(anchor, 'getBoundingClientRect')
      .mockReturnValueOnce(new DOMRect(0, 60, 300, 100))
      .mockReturnValue(new DOMRect(0, 20, 300, 100));

    const dialog: EntryDeleteDialog = harness.routeDebugElement!
      .query(By.directive(EntryDeleteDialog)).componentInstance;
    dialog.deletedEntry.emit(lastPage.items[0].entry);
    requestPage(0, 75).flush({
      page: 0,
      size: 75,
      totalPages: 1,
      totalElements: 26,
      items: [libraryPage(0, 1, 1).items[0], libraryPage(0, 1, 2).items[0]],
    });
    await harness.fixture.whenStable();

    expect(root.querySelectorAll('app-entry-card')).toHaveLength(2);
    expect(root.querySelector('#entry-details-3')).toBeNull();
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -40, behavior: 'instant' });
    http.verify();
  });

  it('refreshes long libraries in blocks of 100 and resumes at the next 25-group page', async () => {
    const { harness, http, root, intersect, requestPage } = await openLibrary();
    const total = 160;
    for (let page = 0; page < 5; page++) {
      requestPage(page).flush(completePage(page, 25, total));
      await harness.fixture.whenStable();
      if (page < 4) {
        intersect();
      }
    }

    const dialog: EntryEditorDialog = harness.routeDebugElement!
      .query(By.directive(EntryEditorDialog)).componentInstance;
    dialog.savedEntry.emit(libraryPage(0, 1, 101).items[0].entry);
    requestPage(0, 100).flush(completePage(0, 100, total));
    requestPage(1, 100).flush(completePage(1, 100, total));
    await harness.fixture.whenStable();
    expect(root.querySelectorAll('app-entry-card')).toHaveLength(125);
    expect(root.querySelector('[data-library-entry-id="126"]')).toBeNull();

    intersect();
    requestPage(5).flush(completePage(5, 25, total));
    await harness.fixture.whenStable();
    expect(root.querySelectorAll('app-entry-card')).toHaveLength(150);
    expect(root.querySelector('[data-library-entry-id="126"]')).toBeTruthy();
    http.verify();
  });
});
