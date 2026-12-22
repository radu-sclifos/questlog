import { Select } from '../../../../shared/select/select';
import { ChangeDetectionStrategy, Component, computed, inject, input, OnChanges, output, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, ValueChangeEvent } from '@angular/forms';
import { filter, of, switchMap, timer } from 'rxjs';
import { EntryOwnership, EntryStatus } from '../../models/entry';
import { ENTRY_OWNERSHIP_LABELS, ENTRY_STATUS_LABELS } from '../../models/entry-labels';
import { EntryService } from '../../services/entry.service';
import { SearchCriteria } from '../../../../shared/search/search-criteria';
import { SortDirection } from '../../../../shared/search/sort-criteria';
import { FilterOperator } from '../../../../shared/search/filter-criteria';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-entry-list-header',
  imports: [Select, ReactiveFormsModule],
  templateUrl: './entry-list-header.html',
  host: { class: 'block' },
})
export class EntryListHeader implements OnChanges {
  readonly criteriaChange = output<SearchCriteria>();
  readonly username = input.required<string>();
  readonly selectedStatus = input<EntryStatus | ''>('');

  private readonly entries = inject(EntryService);
  protected readonly filtersOpen = signal(false);
  private readonly platformUser = signal<string | undefined>(undefined);
  protected readonly platforms = rxResource({
    params: () => this.platformUser(),
    stream: ({ params }) => this.entries.getLibraryPlatforms(params),
  });
  private readonly availablePlatforms = computed(() => [
    { value: '', label: this.platforms.isLoading() ? 'Loading platforms…' : 'All platforms' },
    { value: 'unset', label: 'Not set' },
    ...(this.platforms.hasValue() ? this.platforms.value() : []).map(({ id, name }) => ({ value: id, label: name })),
  ]);
  protected readonly ownershipOptions = [
    { value: '', label: 'All ownership' },
    { value: 'unset', label: 'Not set' },
    ...Object.values(EntryOwnership).map(value => ({ value, label: ENTRY_OWNERSHIP_LABELS[value] })),
  ];

  private readonly fb = inject(FormBuilder).nonNullable;
  protected readonly form = this.fb.group({
    search: '',
    status: this.fb.control<EntryStatus | ''>(''),
    platform: this.fb.control<number | 'unset' | ''>(''),
    ownership: this.fb.control<EntryOwnership | 'unset' | ''>(''),
    hasNotes: false,
    sortBy: this.fb.control<'status' | 'game.name' | 'score'>('status'),
    sortDirection: SortDirection.ASC,
  });

  protected readonly statuses = [
    { value: '', label: 'All statuses' },
    ...Object.values(EntryStatus).map(value => ({ value, label: ENTRY_STATUS_LABELS[value] })),
  ];
  protected readonly sortOptions = [
    { value: 'status', label: 'Status' },
    { value: 'game.name', label: 'Title' },
    { value: 'score', label: 'Rating' },
  ];
  protected readonly SortDirection = SortDirection;

  constructor() {
    this.form.events
      .pipe(
        filter((event) => event instanceof ValueChangeEvent),
        // Only typing waits
        switchMap((event) => (event.source === this.form.controls.search ? timer(300) : of(0))),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.criteriaChange.emit(this.buildCriteria());
      });
  }

  ngOnChanges(): void {
    this.filtersOpen.set(false);
    this.platformUser.set(undefined);
    this.form.reset({ status: this.selectedStatus() }, { emitEvent: false });
  }

  protected toggleFilters(): void {
    this.filtersOpen.update(open => !open);
    if (this.filtersOpen()) this.platformUser.set(this.username());
  }

  refreshPlatforms(): void {
    if (this.platformUser()) this.platforms.reload();
  }

  protected platformOptions() {
    const options = this.availablePlatforms();
    const id = this.form.controls.platform.value;
    // Editing or deleting the last game on this platform can remove it from the results.
    if (typeof id === 'number' && !options.some(option => option.value === id)) {
      return [...options, { value: id, label: 'Unavailable platform' }];
    }
    return options;
  }

  protected activeFilters() {
    const { status, platform, ownership, hasNotes } = this.form.controls;
    const filters = [];
    if (status.value) {
      filters.push({ control: status, label: ENTRY_STATUS_LABELS[status.value] });
    }
    if (platform.value) {
      const label = platform.value === 'unset' ? 'Platform not set'
        : this.availablePlatforms().find(item => item.value === platform.value)?.label ?? 'Unavailable platform';
      filters.push({ control: platform, label });
    }
    if (ownership.value) {
      const label = ownership.value === 'unset' ? 'Ownership not set' : ENTRY_OWNERSHIP_LABELS[ownership.value];
      filters.push({ control: ownership, label });
    }
    if (hasNotes.value) {
      filters.push({ control: hasNotes, label: 'Has notes' });
    }
    return filters;
  }

  protected reverseOrder(): void {
    const control = this.form.controls.sortDirection;
    control.setValue(control.value === SortDirection.ASC ? SortDirection.DESC : SortDirection.ASC);
  }

  protected clearFilters(): void {
    this.form.patchValue({ search: '', status: '', platform: '', ownership: '', hasNotes: false });
  }

  private buildCriteria(): SearchCriteria {
    const { search, status, platform, ownership, hasNotes, sortBy, sortDirection } = this.form.getRawValue();
    const criteria = new SearchCriteria();

    if (search.trim()) {
      criteria.addFilter({
        field: 'game.name',
        operator: FilterOperator.GAME_TITLE_MATCH,
        value: search.trim(),
      });
    }

    for (const [field, value] of Object.entries({ status, 'platform.id': platform, ownership })) {
      if (value === 'unset') {
        criteria.addFilter({ field, operator: FilterOperator.IS_NULL });
      } else if (value !== '') {
        criteria.addFilter({ field, operator: FilterOperator.EQUAL, value });
      }
    }

    if (hasNotes) {
      criteria.addFilter({ field: 'notes', operator: FilterOperator.IS_NOT_BLANK });
    }

    this.buildSort(criteria, sortBy, sortDirection);

    return criteria;
  }

  private buildSort(criteria: SearchCriteria, sortBy: string, sortDirection: SortDirection): void {
    // Sorts are applied in list order: the selected field comes first,
    // then title ASC breaks ties unless title is already the selected field
    criteria.addSort({
      field: sortBy,
      direction: sortDirection,
      nullsLast: sortBy === 'score',
    });

    if (sortBy !== 'game.name') {
      criteria.addSort({
        field: 'game.name',
        direction: SortDirection.ASC,
      });
    }
  }
}
