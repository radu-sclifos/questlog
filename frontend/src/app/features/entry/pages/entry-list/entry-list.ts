import { EntryListHeader } from '../../components/entry-list-header/entry-list-header';
import { Component, computed, effect, ElementRef, inject, signal, viewChild, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  catchError,
  combineLatest,
  distinctUntilChanged,
  EMPTY,
  expand,
  finalize,
  map,
  of,
  startWith,
  Subject,
  switchMap,
  toArray,
} from 'rxjs';
import { AuthService } from '../../../auth/services/auth.service';
import { ProfileService } from '../../../profile/services/profile.service';
import { LibraryGroup } from '../../components/library-group/library-group';
import { EntryEditorDialog } from '../../components/entry-editor-dialog/entry-editor-dialog';
import { EntryDeleteDialog } from '../../components/entry-delete-dialog/entry-delete-dialog';
import { EntryService } from '../../services/entry.service';
import { Entry, EntryStatus } from '../../models/entry';
import { FilterOperator } from '../../../../shared/search/filter-criteria';
import { LibraryPage } from '../../models/library-page';
import { ToastService } from '../../../../shared/toast/toast.service';
import { EntrySearchCriteria } from '../../models/entry-search-criteria';
import { SearchCriteria } from '../../../../shared/search/search-criteria';

interface LibraryRequest {
  criteria: EntrySearchCriteria;
  fromPage: number;
  throughPage: number;
}

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-entry-list',
  imports: [EntryListHeader, LibraryGroup, EntryEditorDialog, EntryDeleteDialog, RouterLink],
  templateUrl: './entry-list.html',
  styleUrl: './entry-list.scss',
})
export class EntryList {
  private readonly entryService = inject(EntryService);
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly profileService = inject(ProfileService);

  private readonly searchRequested = new Subject<LibraryRequest>();
  private currentCriteria?: EntrySearchCriteria;
  private readonly defaultPageSize = 25;
  private readonly editorDialog = viewChild.required<EntryEditorDialog>('editorDialog');
  private editingEntry = false;

  protected readonly username = signal('');
  protected readonly routeStatus = signal<EntryStatus | ''>('');
  protected readonly failedRequest = signal<LibraryRequest | null>(null);
  protected readonly loading = signal(false);
  protected readonly result = signal<{ page: LibraryPage; criteria: EntrySearchCriteria } | null>(null);
  protected readonly page = computed(() => this.result()?.page);
  protected readonly expandedAddOnId = signal<number | null>(null);
  protected readonly hasNextPage = computed(() => {
    const page = this.page();
    return !!page && page.page + 1 < page.totalPages;
  });

  protected readonly canEdit = computed(() => this.auth.user()?.username === this.username());
  private readonly displayName = toSignal(
    this.route.paramMap.pipe(
      map((params) => params.get('username')),
      distinctUntilChanged(),
      switchMap((username) =>
        username
          ? this.profileService.get(username).pipe(
              map((profile) => profile.displayName),
              catchError(() => of(null)),
              startWith(null),
            )
          : of(null),
      ),
    ),
  );
  protected readonly libraryTitle = computed(() => {
    if (this.canEdit()) {
      return 'Your library';
    }
    const displayName = this.displayName();
    return displayName ? `${displayName}'s library` : 'Library';
  });

  private readonly listStart = viewChild<ElementRef<HTMLElement>>('listStart');
  private readonly loadMoreButton = viewChild<ElementRef<HTMLButtonElement>>('loadMoreButton');

  constructor() {
    effect((onCleanup) => {
      const target = this.loadMoreButton()?.nativeElement;
      const page = this.page();
      if (!target || !page || this.loading() || typeof IntersectionObserver === 'undefined') {
        return;
      }

      const observer = new IntersectionObserver((entries) => {
        if (this.page() === page && entries.some((entry) => entry.isIntersecting)) {
          this.loadNextPage();
        }
      }, { rootMargin: '0px 0px 400px 0px' });
      observer.observe(target);
      onCleanup(() => observer.disconnect());
    });

    // A new search or refresh cancels any in-flight page request.
    this.searchRequested
      .pipe(
        switchMap((request) => {
          this.failedRequest.set(null);
          this.loading.set(true);

          const fetchPage = (pageNumber: number) => this.entryService.searchLibrary(
            Object.assign(new EntrySearchCriteria(request.criteria.username), request.criteria, { pageNumber }),
          );

          return fetchPage(request.fromPage).pipe(
            expand((page) => {
              const nextPage = page.page + 1;
              return nextPage <= request.throughPage && nextPage < page.totalPages
                ? fetchPage(nextPage)
                : EMPTY;
            }),
            toArray(),
            map((pages) => ({ pages, request })),
            catchError((error: unknown) => {
              this.failedRequest.set(request);
              console.error('Error during load entries list:', error);
              return EMPTY;
            }),
            finalize(() => this.loading.set(false)),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe(({ pages, request }) => {
        const lastPage = pages[pages.length - 1];
        const previousItems = request.fromPage > 0 ? this.page()?.items ?? [] : [];
        const items = new Map(previousItems.map((group) => [group.entry.id, group]));
        for (const page of pages) {
          for (const group of page.items) {
            items.set(group.entry.id, group);
          }
        }
        this.result.set({ page: { ...lastPage, items: [...items.values()] }, criteria: request.criteria });
      });

    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(
        map(([params, query]) => ({
          username: params.get('username') ?? '',
          status: query.get('status'),
        })),
        distinctUntilChanged((a, b) => a.username === b.username && a.status === b.status),
        takeUntilDestroyed(),
      )
      .subscribe(({ username, status }) => {
        this.username.set(username);
        const validStatus = Object.values(EntryStatus).includes(status as EntryStatus)
          ? (status as EntryStatus)
          : '';
        this.routeStatus.set(validStatus);
        const criteria = new SearchCriteria();
        if (validStatus) {
          criteria.addFilter({
            field: 'status',
            operator: FilterOperator.EQUAL,
            value: validStatus,
          });
        }
        this.onCriteriaChange(criteria);
      });
  }

  protected onCriteriaChange(criteria: SearchCriteria): void {
    const listStart = this.listStart()?.nativeElement;
    if (listStart && listStart.getBoundingClientRect().top < 0) {
      listStart.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
    this.expandedAddOnId.set(null);
    this.result.set(null);
    this.currentCriteria = Object.assign(new EntrySearchCriteria(this.username()), criteria, {
      pageNumber: 0,
      pageSize: this.defaultPageSize,
    });
    this.reloadLibrary();
  }

  protected addEntry(): void {
    this.editingEntry = false;
    this.editorDialog().open();
  }

  protected editEntry(entry: Entry): void {
    this.editingEntry = true;
    this.editorDialog().open(entry);
  }

  protected onEntrySaved(): void {
    if (this.editingEntry) {
      this.toast.success('Game updated.');
    } else {
      this.toast.success('Game added.');
    }
    this.reloadLibrary();
  }

  protected onEntryDeleted(entry: Entry): void {
    if (this.expandedAddOnId() === entry.id) {
      this.expandedAddOnId.set(null);
    }
    this.toast.success('Game deleted.');
    this.reloadLibrary();
  }

  private reloadLibrary(): void {
    if (this.currentCriteria) {
      this.searchRequested.next({
        criteria: this.currentCriteria,
        fromPage: 0,
        throughPage: this.page()?.page ?? 0,
      });
    }
  }

  protected loadNextPage(): void {
    const result = this.result();
    if (!result || !this.hasNextPage() || this.loading() || this.failedRequest()) {
      return;
    }
    const nextPage = result.page.page + 1;
    this.searchRequested.next({ criteria: result.criteria, fromPage: nextPage, throughPage: nextPage });
  }

  protected retry(): void {
    const request = this.failedRequest();
    if (request && !this.loading()) {
      this.searchRequested.next(request);
    }
  }
}
