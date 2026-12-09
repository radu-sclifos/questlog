import { EntryListHeader } from '../../components/entry-list-header/entry-list-header';
import { Component, computed, effect, ElementRef, inject, signal, viewChild, ChangeDetectionStrategy } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import {
  catchError,
  combineLatest,
  distinctUntilChanged,
  EMPTY,
  finalize,
  map,
  of,
  startWith,
  Subject,
  switchMap,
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

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-entry-list',
  imports: [EntryListHeader, LibraryGroup, EntryEditorDialog, EntryDeleteDialog, RouterLink],
  host: { '[class.has-pagination]': 'hasPagination()' },
  templateUrl: './entry-list.html',
  styleUrl: './entry-list.scss',
})
export class EntryList {
  private readonly entryService = inject(EntryService);
  private readonly toast = inject(ToastService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly profileService = inject(ProfileService);

  private readonly searchRequested = new Subject<EntrySearchCriteria>();
  private currentCriteria?: EntrySearchCriteria;
  private readonly defaultPageSize = 25;
  private readonly editorDialog = viewChild.required<EntryEditorDialog>('editorDialog');
  private editingEntry = false;

  protected readonly username = signal('');
  protected readonly routeStatus = signal<EntryStatus | ''>('');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly loading = signal(false);
  protected readonly result = signal<{ page: LibraryPage; criteria: EntrySearchCriteria } | null>(null);
  protected readonly page = computed(() => this.result()?.page);
  protected readonly expandedAddOnId = signal<number | null>(null);
  protected readonly hasPagination = computed(
    () => (this.page()?.totalPages ?? 0) > 1 && !this.errorMessage(),
  );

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
  private readonly paginationControls = viewChild<ElementRef<HTMLElement>>('paginationControls');

  constructor() {
    effect((onCleanup) => {
      const pagSidebar = this.paginationControls()?.nativeElement;
      if (!pagSidebar) {
        return;
      }

      // Keep the sticky offset centered even when the controls change height
      const observer = new ResizeObserver(() => {
        pagSidebar.style.setProperty('--pagination-height', `${pagSidebar.offsetHeight}px`);
      });
      observer.observe(pagSidebar);
      onCleanup(() => observer.disconnect());
    });

    // Listen before the route emits the initial search criteria
    this.searchRequested
      .pipe(
        switchMap((criteria) => {
          this.errorMessage.set(null);
          this.loading.set(true);

          return this.entryService.searchLibrary(criteria).pipe(
            map((page) => ({ page, criteria })),
            catchError((error: unknown) => {
              this.errorMessage.set('Unable to load this library.');
              console.error('Error during load entries list:', error);
              return EMPTY;
            }),
            finalize(() => this.loading.set(false)),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe(({ page, criteria }) => {
        // Deleting the last item on a page can move the last available page back.
        if (page.page > 0 && page.page >= page.totalPages && this.currentCriteria) {
          this.requestPage(Math.max(0, page.totalPages - 1));
          return;
        }
        const previousPage = this.page()?.page;
        this.result.set({ page, criteria });
        if (previousPage !== undefined && previousPage !== page.page) {
          this.listStart()?.nativeElement.scrollIntoView({ block: 'start', behavior: 'instant' });
        }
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
        this.result.set(null);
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
    this.expandedAddOnId.set(null);
    this.currentCriteria = Object.assign(new EntrySearchCriteria(this.username()), criteria);
    this.currentCriteria.pageNumber = 0;
    this.currentCriteria.pageSize = this.page()?.size ?? this.defaultPageSize;
    this.searchRequested.next(this.currentCriteria);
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
      this.searchRequested.next(this.currentCriteria);
    }
  }

  protected onPageChange(page: number): void {
    const result = this.page();
    if (
      !result ||
      this.loading() ||
      !Number.isInteger(page) ||
      page < 0 ||
      page >= result.totalPages ||
      page === result.page
    ) {
      return;
    }
    this.requestPage(page);
  }

  private requestPage(page: number): void {
    if (!this.currentCriteria) {
      return;
    }
    this.expandedAddOnId.set(null);
    this.currentCriteria = Object.assign(
      new EntrySearchCriteria(this.username()),
      this.currentCriteria,
      { pageNumber: page },
    );
    this.searchRequested.next(this.currentCriteria);
  }

  protected readonly firstResult = computed(() => {
    const result = this.page();
    return result?.totalElements ? result.page * result.size + 1 : 0;
  });
  protected readonly lastResult = computed(() => {
    const result = this.page();
    return result ? Math.min((result.page + 1) * result.size, result.totalElements) : 0;
  });
  protected readonly visiblePages = computed(() => {
    const result = this.page();
    if (!result || result.totalPages === 0) {
      return [];
    }
    const count = Math.min(3, result.totalPages);
    const start = Math.max(0, Math.min(result.page - 1, result.totalPages - count));
    return Array.from({ length: count }, (_, index) => start + index);
  });

  protected readonly pageOptions = computed(() =>
    Array.from({ length: this.page()?.totalPages ?? 0 }, (_, index) => index),
  );
}
