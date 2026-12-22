import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { finalize } from 'rxjs';
import { Select } from '../../../../shared/select/select';
import { ToastService } from '../../../../shared/toast/toast.service';
import { AuthService } from '../../../auth/services/auth.service';
import { EntryOwnership, EntryStatus } from '../../../entry/models/entry';
import { OWNERSHIP_OPTIONS, STATUS_OPTIONS } from '../../../entry/models/entry-labels';
import { Platform } from '../../../games/models/platform';
import { sortPlatforms } from '../../../games/models/platform-order';
import { ProfileService } from '../../services/profile.service';

@Component({
  selector: 'app-preferences',
  imports: [ReactiveFormsModule, Select],
  templateUrl: './preferences.html',
})
export class Preferences {
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly initial = this.auth.user()?.preferences;
  private readonly catalog = signal<Platform[]>([]);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);
  protected readonly saving = signal(false);
  protected readonly statuses = STATUS_OPTIONS;
  protected readonly ownerships = OWNERSHIP_OPTIONS;
  protected readonly form = new FormGroup({
    status: new FormControl<EntryStatus | null>(this.initial?.status ?? null),
    ownership: new FormControl<EntryOwnership | null>(this.initial?.ownership ?? null),
  });
  protected readonly picker = new FormControl<number | null>(null);
  protected readonly ranked = signal<Platform[]>([]);
  protected readonly dragging = signal<number | null>(null);
  protected readonly options = computed(() => {
    const selected = new Set(this.ranked().map(platform => platform.id));
    const remaining = this.catalog().filter(platform => !selected.has(platform.id));
    return [
      { value: null, label: remaining.length ? 'Add a platform' : 'No more platforms available' },
      ...remaining.map(platform => ({ value: platform.id, label: platform.name })),
    ];
  });

  constructor() {
    inject(ProfileService).preferencePlatforms().pipe(
      takeUntilDestroyed(),
      finalize(() => this.loading.set(false)),
    ).subscribe({
      next: platforms => {
        this.catalog.set(sortPlatforms(platforms));
        const byId = new Map(platforms.map(platform => [platform.id, platform]));
        this.ranked.set((this.initial?.platformIds ?? []).flatMap(id => byId.get(id) ?? []));
      },
      error: () => this.failed.set(true),
    });

    this.picker.valueChanges.pipe(takeUntilDestroyed()).subscribe(id => {
      const platform = this.catalog().find(item => item.id === id);
      if (platform) this.ranked.update(items => [...items, platform]);
      this.picker.reset(null, { emitEvent: false });
    });
  }

  protected remove(id: number) {
    this.ranked.update(items => items.filter(item => item.id !== id));
  }

  protected move(from: number, to: number) {
    const items = [...this.ranked()];
    items.splice(to, 0, ...items.splice(from, 1));
    this.ranked.set(items);
  }

  protected startDrag(event: PointerEvent, list: HTMLElement, id: number) {
    if (this.saving() || !event.isPrimary || event.button !== 0) return;
    list.setPointerCapture(event.pointerId);
    this.dragging.set(id);
  }

  protected drag(event: PointerEvent) {
    const id = this.dragging();
    if (id === null || !event.isPrimary) return;
    const list = event.currentTarget as HTMLElement;
    const row = document.elementFromPoint(event.clientX, event.clientY)?.closest('li');
    if (row?.parentElement !== list) return;
    const from = this.ranked().findIndex(item => item.id === id);
    const to = Array.from(list.children).indexOf(row);
    if (from !== to) this.move(from, to);
  }

  protected save() {
    if (this.saving() || this.loading() || this.failed()) return;
    this.saving.set(true);
    this.auth.savePreferences({
      ...this.form.getRawValue(),
      platformIds: this.ranked().map(item => item.id),
    }).pipe(finalize(() => this.saving.set(false))).subscribe({
      next: () => this.toast.success('Preferences saved.'),
      error: () => this.toast.error('Unable to save preferences. Please try again.'),
    });
  }
}
