import { CurrencyPipe } from '@angular/common';
import { Component, computed, input, model, output, signal, ChangeDetectionStrategy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Entry } from '../../models/entry';
import { ENTRY_OWNERSHIP_LABELS } from '../../models/entry-labels';

import { EntryStatusBadge } from '../entry-status-badge/entry-status-badge';

// Match complete, single-line spans of supported formatting.
const noteFormatting = new RegExp([
  /(?<!\*)\*\*(?![\s*])([^*\r\n]+?)(?<!\s)\*\*(?!\*)/.source,
  /(?<!\*)\*(?![\s*])([^*\r\n]+?)(?<!\s)\*(?!\*)/.source,
  /(?<!~)~~(?![\s~])([^~\r\n]+?)(?<!\s)~~(?!~)/.source,
].join('|'), 'g');

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [CurrencyPipe, EntryStatusBadge, RouterLink],
  selector: 'app-entry-card',
  templateUrl: './entry-card.html',
  styleUrl: './entry-card.scss',
  host: { class: 'block' },
})
export class EntryCard {
  readonly entry = input.required<Entry>();
  readonly canEdit = input(false);
  readonly compact = input(false);
  readonly contextOnly = input(false);
  readonly expanded = model(false);
  readonly editRequested = output<Entry>();
  readonly deleteRequested = output<Entry>();

  protected readonly ownershipLabels = ENTRY_OWNERSHIP_LABELS;
  protected readonly noteParts = computed(() => {
    const notes = this.entry().notes;
    if (!notes?.trim()) return null;

    const parts: { style: 'plain' | 'bold' | 'italic' | 'strike'; text: string }[] = [];
    let offset = 0;
    for (const match of notes.matchAll(noteFormatting)) {
      if (match.index > offset) {
        parts.push({ style: 'plain', text: notes.slice(offset, match.index) });
      }

      const [marked, bold, italic, strike] = match;
      if (bold !== undefined) {
        parts.push({ style: 'bold', text: bold });
      } else if (italic !== undefined) {
        parts.push({ style: 'italic', text: italic });
      } else {
        parts.push({ style: 'strike', text: strike });
      }
      offset = match.index + marked.length;
    }

    if (offset < notes.length) {
      parts.push({ style: 'plain', text: notes.slice(offset) });
    }
    return parts;
  });

  private readonly failedCoverId = signal<string | null>(null);

  protected readonly coverUrl = computed(() => {
    const imageId = this.entry().game.coverImageId;
    return imageId && imageId !== this.failedCoverId()
      ? `https://images.igdb.com/igdb/image/upload/t_cover_small/${encodeURIComponent(imageId)}.jpg`
      : null;
  });

  protected onCoverError(): void {
    this.failedCoverId.set(this.entry().game.coverImageId);
  }

  protected toggleExpanded(): void {
    this.expanded.update((value) => !value);
  }
}
