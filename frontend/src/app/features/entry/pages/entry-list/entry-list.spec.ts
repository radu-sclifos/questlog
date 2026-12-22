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

async function openLibrary(url = '/list/player') {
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
  const harness = await RouterTestingHarness.create(url);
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

describe('EntryList', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('loads platforms on demand and combines, removes and clears filters without losing sorting', async () => {
    const { harness, http, root, requestPage } = await openLibrary();
    const url = '/api/entries/library/platforms?username=player';
    const click = (label: string, scope: Element = root) => {
      [...scope.querySelectorAll('button')].find(button => button.textContent?.trim().startsWith(label))!.click();
      harness.detectChanges();
    };
    const select = (field: string, label: string) => {
      const trigger = root.querySelector<HTMLButtonElement>(`#${field}`)!;
      trigger.click();
      harness.detectChanges();
      click(label, trigger.parentElement!.querySelector('[popover]')!);
    };
    requestPage(0).flush(libraryPage(0, 1, 1));
    harness.detectChanges();
    http.expectNone(url);
    click('Filters');
    http.expectOne(url).flush([{ id: 42, name: 'PlayStation 5' }]);
    await harness.fixture.whenStable();
    http.expectNone('/api/entries/library/search');

    select('sort-by', 'Rating');
    requestPage(0).flush(libraryPage(0, 1, 1));
    select('filter-platform', 'PlayStation 5');
    requestPage(0).flush(libraryPage(0, 1, 1));
    select('filter-ownership', 'Subscription');
    const combined = requestPage(0);
    expect(combined.request.body.filters).toEqual([
      { field: 'platform.id', operator: 'EQUAL', value: 42 },
      { field: 'ownership', operator: 'EQUAL', value: 'SUBSCRIPTION' },
    ]);
    combined.flush(libraryPage(0, 1, 1));
    click('Filters');
    click('PlayStation 5');
    const remaining = requestPage(0);
    expect(remaining.request.body.filters).toEqual([combined.request.body.filters[1]]);
    remaining.flush(libraryPage(0, 1, 1));
    click('Filters');
    select('filter-platform', 'Not set');
    const missing = requestPage(0);
    expect(missing.request.body.filters[0]).toEqual({ field: 'platform.id', operator: 'IS_NULL' });
    missing.flush(libraryPage(0, 1, 1));
    root.querySelector<HTMLInputElement>('input[formControlName="hasNotes"]')!.click();
    const withNotes = requestPage(0);
    expect(withNotes.request.body.filters).toEqual([
      ...missing.request.body.filters,
      { field: 'notes', operator: 'IS_NOT_BLANK' },
    ]);
    withNotes.flush(libraryPage(0, 1, 1));
    click('Filters');
    click('Has notes');
    const withoutNotes = requestPage(0);
    expect(withoutNotes.request.body.filters).toEqual(missing.request.body.filters);
    withoutNotes.flush(libraryPage(0, 1, 1));
    click('Clear filters');
    const cleared = requestPage(0);
    expect(cleared.request.body.filters).toEqual([]);
    expect(cleared.request.body.sorts[0].field).toBe('score');
    cleared.flush(libraryPage(0, 1, 1));
    http.verify();
  });

  it('refreshes platform choices after a save and resets them when switching libraries', async () => {
    const { harness, http, root, requestPage } = await openLibrary();
    const page = libraryPage(0, 1, 1);
    requestPage(0).flush(page);
    harness.detectChanges();
    const toggle = root.querySelector<HTMLButtonElement>('app-entry-list-header button.btn')!;
    toggle.click();
    harness.detectChanges();
    const url = '/api/entries/library/platforms?username=';
    http.expectOne(url + 'player').flush([]);
    await harness.fixture.whenStable();

    const dialog: EntryEditorDialog = harness.routeDebugElement!
      .query(By.directive(EntryEditorDialog)).componentInstance;
    dialog.savedEntry.emit(page.items[0].entry);
    harness.detectChanges();
    requestPage(0).flush(page);
    http.expectOne(url + 'player').flush([{ id: 1, name: 'Console' }]);
    await harness.fixture.whenStable();
    expect(root.textContent).toContain('Console');

    await harness.navigateByUrl('/list/other');
    requestPage(0).flush(page);
    expect(root.querySelector('#filter-platform')).toBeNull();
    toggle.click();
    harness.detectChanges();
    expect(root.textContent).not.toContain('Console');
    http.expectOne(url + 'other').flush([]);
    http.verify();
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

  it('shows the status from a profile link as a removable filter without opening the panel', async () => {
    const { harness, http, root, requestPage } = await openLibrary('/list/player?status=PLAYING');
    const filtered = requestPage(0);
    expect(filtered.request.body.filters).toEqual([{ field: 'status', operator: 'EQUAL', value: 'PLAYING' }]);
    filtered.flush(libraryPage(0, 1, 1));
    harness.detectChanges();
    expect(root.querySelector('#filter-status')).toBeNull();
    expect(root.querySelector('app-entry-list-header .btn .badge')?.textContent?.trim()).toBe('1');
    const badge = root.querySelector<HTMLButtonElement>('app-entry-list-header button.badge')!;
    expect(badge.textContent).toContain('Playing');
    badge.click();
    const cleared = requestPage(0);
    expect(cleared.request.body.filters).toEqual([]);
    cleared.flush(libraryPage(0, 1, 1));
    harness.detectChanges();
    expect(root.querySelector('app-entry-list-header .badge')).toBeNull();
    http.verify();
  });

  it('restarts on a filter change and cancels the previous page request', async () => {
    const { harness, http, root, intersect, requestPage } = await openLibrary();
    requestPage(0).flush(libraryPage(0, 2, 1));
    await harness.fixture.whenStable();
    intersect();
    const pending = requestPage(1);

    root.querySelector<HTMLButtonElement>('app-entry-list-header button.btn')!.click();
    harness.detectChanges();
    http.expectOne('/api/entries/library/platforms?username=player').flush([]);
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
