import { Select } from '../../../../shared/select/select';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, ElementRef, inject, output, signal, viewChild, ChangeDetectionStrategy } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { catchError, finalize, of, Subject, switchMap, tap } from 'rxjs';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AuthService } from '../../../auth/services/auth.service';
import { GameService } from '../../../games/services/game.service';
import { GameSearchResult } from '../../../games/components/game-search-result/game-search-result';
import { Platform } from '../../../games/models/platform';
import { sortPlatforms } from '../../../games/models/platform-order';
import { GameSuggestion } from '../../../games/models/game-suggestion';
import { Entry, EntryOwnership, EntryStatus, SaveEntryRequest } from '../../models/entry';
import { OWNERSHIP_OPTIONS, STATUS_OPTIONS } from '../../models/entry-labels';
import { EntryService } from '../../services/entry.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-entry-editor-dialog',
  imports: [Select, ReactiveFormsModule, GameSearchResult],
  templateUrl: './entry-editor-dialog.html',
})
export class EntryEditorDialog {
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  private readonly auth = inject(AuthService);
  private readonly entryService = inject(EntryService);
  private readonly gameService = inject(GameService);
  private readonly suggestionQueries = new Subject<string | null>();

  private readonly platformQueries = new Subject<number | null>();
  protected readonly platforms = signal<Platform[]>([]);
  protected readonly platformsLoading = signal(false);
  protected readonly platformsError = signal(false);

  protected readonly titleFocused = signal(false);
  protected readonly highlightedIndex = signal(-1);
  private readonly suggestionState = toSignal(this.suggestionQueries.pipe(
    tap(() => this.highlightedIndex.set(-1)),
    switchMap(name => this.gameService.searchSuggestions(name, 5)),
  ), { initialValue: { items: [] as GameSuggestion[], loading: false, error: false } });
  protected readonly suggestions = computed(() => this.suggestionState().items);
  protected readonly suggestionsLoading = computed(() => this.suggestionState().loading);
  protected readonly suggestionsError = computed(() => this.suggestionState().error);

  readonly savedEntry = output<Entry>();
  //meant to block the saving button and not allow the user to add multiple times the same Entry
  protected readonly saving = signal(false);
  protected readonly showMoreInfo = signal(false);
  //if there's an Entry inside editingEntry that means that we're editing, so we apply the corresponding behavior
  protected readonly editingEntry = signal<Entry | null>(null);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly statuses = STATUS_OPTIONS;
  protected readonly ownerships = OWNERSHIP_OPTIONS;
  protected readonly platformOptions = computed(() => {
    const current = this.editingEntry()?.platform;
    const pending = this.platformsLoading() || this.platformsError();
    const platforms = pending && current ? [current] : this.platforms();
    let label = 'Not specified';
    if (this.platformsLoading()) label = 'Loading platforms...';
    else if (this.platformsError()) label = 'Unable to load platforms';
    else if (!this.form.controls.gameId.value) label = 'Select a game first';
    else if (!platforms.length) label = 'No platforms available';
    return [
      { value: null, label },
      ...platforms.map(platform => ({ value: platform.id, label: platform.name })),
    ];
  });
  protected readonly notesLimit = 700;

  protected readonly form = new FormGroup({
    platformId: new FormControl<number | null>(null),
    gameId: new FormControl<number | null>(null, [Validators.required, Validators.min(1)]),
    title: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/\S/)],
    }),
    score: new FormControl<number | null>(null, [
      Validators.min(0),
      Validators.max(10),
      Validators.pattern(/^\d+(?:\.5)?$/),
    ]),
    status: new FormControl<EntryStatus | null>(null),
    ownership: new FormControl<EntryOwnership | null>(null),
    playtime: new FormControl<number | null>(null, [
      Validators.min(0),
      Validators.pattern(/^\d+$/),
    ]),
    achievementsUnlocked: new FormControl<number | null>(null, [
      Validators.min(0), Validators.max(2147483647), Validators.pattern(/^\d+$/),
    ]),
    achievementsTotal: new FormControl<number | null>(null, [
      Validators.min(0), Validators.max(2147483647), Validators.pattern(/^\d+$/),
    ]),
    amountSpent: new FormControl('', {
      nonNullable: true,
      validators: Validators.pattern(/^\d{1,8}([.,]\d{1,2})?$/),
    }),
    notes: new FormControl('', {
      nonNullable: true,
      validators: (control) => [...control.value].length > this.notesLimit ? { maxlength: true } : null,
    }),
  }, { validators: (control) => {
    const { achievementsUnlocked, achievementsTotal } = control.value;
    return achievementsUnlocked != null && achievementsTotal != null && achievementsUnlocked > achievementsTotal
      ? { achievementsOrder: true } : null;
  } });

  protected get notesLength(): number {
    return [...this.form.controls.notes.value].length;
  }

  constructor() {
    // Changing or closing the game cancels any pending platform request.
    this.platformQueries
      .pipe(
        switchMap((id) => {
          this.platforms.set([]);
          this.platformsError.set(false);
          this.platformsLoading.set(id !== null);
          if (id === null) {
            return of(null);
          }
          return this.gameService.platforms(id).pipe(
            catchError(() => {
              this.platformsError.set(true);
              return of(null);
            }),
            finalize(() => this.platformsLoading.set(false)),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((platforms) => {
        this.platforms.set(sortPlatforms(platforms ?? []));
        if (platforms && !this.editingEntry()) {
          const ids = this.auth.user()?.preferences?.platformIds ?? [];
          const match = ids.find(id => platforms.some(platform => platform.id === id));
          this.form.controls.platformId.setValue(match ?? null);
        }
      });

    this.form.controls.title.valueChanges.pipe(takeUntilDestroyed()).subscribe((name) => {
      if (this.editingEntry()) { // Can't search for games if editing
        return;
      }

      // Typed text is not a selection, even when it matches the old name
      this.form.controls.gameId.setValue(null);
      this.form.controls.platformId.setValue(null);
      this.platformQueries.next(null);
      this.suggestionQueries.next(name.trim());
    });
  }

  protected selectGame(game: GameSuggestion): void {
    if (this.editingEntry()) { // Can't select game if editing
      return;
    }

    this.suggestionQueries.next(null);
    this.form.patchValue({ title: game.name, gameId: game.id }, { emitEvent: false });
    this.form.controls.platformId.setValue(null);
    this.platformQueries.next(game.id);
    this.titleFocused.set(false);
  }

  protected onTitleFocusOut(event: FocusEvent): void {
    const container = event.currentTarget as HTMLElement;
    if (!container.contains(event.relatedTarget as Node | null)) this.titleFocused.set(false);
  }

  protected onTitleKeydown(event: KeyboardEvent): void {
    if (this.editingEntry()) { // Can't change title if editing
      return;
    }

    const suggestedGames = this.suggestions();

    if (!this.titleFocused()) {
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.titleFocused.set(false);
    } else if (suggestedGames.length && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      this.highlightedIndex.update((index) => (index + step + suggestedGames.length) % suggestedGames.length);
    } else if (event.key === 'Enter' && suggestedGames.length) {
      event.preventDefault();
      const game = suggestedGames[Math.max(0, this.highlightedIndex())];
      if (game) {
        this.selectGame(game);
      }
    }
  }

  open(entry: Entry | null = null): void {
    if (this.dialog().nativeElement.open) {
      return;
    }
    this.suggestionQueries.next(null);
    this.titleFocused.set(false);
    this.editingEntry.set(entry);
    this.showMoreInfo.set(false);
    const defaults = entry ? null : this.auth.user()?.preferences;
    this.form.reset(
      entry
        ? {
            title: entry.game.name,
            gameId: entry.game.id,
            platformId: entry.platform?.id ?? null,
            score: entry.score,
            status: entry.status,
            ownership: entry.ownership,
            playtime: entry.playtime,
            achievementsUnlocked: entry.achievementsUnlocked,
            achievementsTotal: entry.achievementsTotal,
            amountSpent: entry.amountSpent?.toString() ?? '',
            notes: entry.notes ?? '',
          }
        : { status: defaults?.status ?? null, ownership: defaults?.ownership ?? null },
      { emitEvent: false },
    );
    this.platformQueries.next(entry?.game.id ?? null);
    this.errorMessage.set(null);
    this.dialog().nativeElement.showModal();
  }

  openForGame(game: GameSuggestion): void {
    this.open();
    this.selectGame(game);
  }

  protected close(): void {
    if (!this.saving()) {
      this.platformQueries.next(null);
      this.suggestionQueries.next(null);
      this.dialog().nativeElement.close();
    }
  }

  protected onCancel(event: Event): void {
    if (this.saving()) {
      event.preventDefault();
    } else {
      this.platformQueries.next(null);
      this.suggestionQueries.next(null);
    }
  }

  protected retryPlatforms(): void {
    this.platformQueries.next(this.form.controls.gameId.value);
  }

  protected normalizeScore(): void {
    const control = this.form.controls.score;
    if (control.value !== null) {
      control.setValue(Math.max(0, Math.min(10, Math.floor(control.value * 2) / 2)));
    }
  }

  protected readonly waitingForDefault = computed(() =>
    !this.editingEntry() && this.platformsLoading() && !!this.auth.user()?.preferences?.platformIds.length);

  protected submit(): void {
    if (this.saving() || this.waitingForDefault()) {
      return;
    }
    this.form.markAllAsTouched();
    if (this.form.hasError('achievementsOrder') || this.form.controls.achievementsUnlocked.invalid
        || this.form.controls.achievementsTotal.invalid || this.form.controls.amountSpent.invalid) {
      this.showMoreInfo.set(true);
    }
    if (this.form.invalid || this.form.controls.gameId.value === null) {
      return;
    }

    const value = this.form.getRawValue();
    this.saving.set(true);
    this.errorMessage.set(null);

    const request: SaveEntryRequest = {
      gameId: this.form.controls.gameId.value,
      platformId: value.platformId,
      score: value.score,
      status: value.status,
      ownership: value.ownership,
      playtime: value.playtime,
      achievementsUnlocked: value.achievementsUnlocked,
      achievementsTotal: value.achievementsTotal,
      amountSpent: value.amountSpent ? Number(value.amountSpent.replace(',', '.')) : null,
      notes: value.notes.trim() || null,
    };

    const entry = this.editingEntry();
    const saveRequest = entry
      ? this.entryService.update(entry.id, request)
      : this.entryService.create(request);

    saveRequest.pipe(finalize(() => this.saving.set(false))).subscribe({
      next: (entry) => {
        this.dialog().nativeElement.close();
        this.savedEntry.emit(entry);
      },
      error: (error: unknown) =>
        this.errorMessage.set(
          error instanceof HttpErrorResponse && error.status === 409
            ? 'This game is already in your library.'
            : entry
              ? 'Unable to update the game. Please try again.'
              : 'Unable to add the game. Please try again.',
        ),
    });
  }
}
