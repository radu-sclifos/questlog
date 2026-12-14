import {
  ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Entry } from '../../models/entry';
import { EntrySearchCriteria } from '../../models/entry-search-criteria';
import { LibraryGroup as LibraryGroupData } from '../../models/library-page';
import { EntryService } from '../../services/entry.service';
import { EntryCard } from '../entry-card/entry-card';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-library-group',
  imports: [EntryCard],
  templateUrl: './library-group.html',
  host: { class: 'block' },
})
export class LibraryGroup {
  readonly group = input.required<LibraryGroupData>();
  readonly criteria = input.required<EntrySearchCriteria>();
  readonly canEdit = input(false);
  readonly expandedAddOnId = input<number | null>(null);
  readonly expandedAddOnIdChange = output<number | null>();
  readonly editRequested = output<Entry>();
  readonly deleteRequested = output<Entry>();

  private readonly entries = inject(EntryService);
  private readonly openedOnce = linkedSignal({
    source: this.criteria,
    computation: () => false,
  });
  protected readonly open = linkedSignal({
    source: () => ({ criteria: this.criteria(), entryMatches: this.group().entryMatches }),
    computation: (source, previous) => {
      if (previous?.source.criteria === source.criteria && previous.source.entryMatches === source.entryMatches) {
        return previous.value;
      }
      return !source.entryMatches;
    },
  });
  protected readonly loadedAddOns = rxResource({
    params: () => {
      const group = this.group();
      if (!this.openedOnce() || group.addOns !== null || group.addOnCount === 0) {
        return undefined;
      }
      return { group, criteria: this.criteria() };
    },
    stream: ({ params }) => this.entries.getAddOns(params.group.entry.id, params.criteria),
  });
  protected readonly addOnCount = computed(() => {
    if (this.loadedAddOns.hasValue()) {
      return this.loadedAddOns.value().length;
    }
    return this.group().addOnCount;
  });
  protected readonly addOnsToggleTitle = computed(() => {
    if (this.open()) {
      return 'Hide add-ons';
    }
    return 'Show add-ons';
  });
  protected readonly addOns = computed(() => {
    const inlineAddOns = this.group().addOns;
    if (inlineAddOns !== null) {
      return inlineAddOns;
    }
    if (this.loadedAddOns.hasValue()) {
      return this.loadedAddOns.value();
    }
    return [];
  });

  protected toggleAddOns(): void {
    const open = !this.open();
    this.open.set(open);
    if (open) {
      this.openedOnce.set(true);
    }
  }

  protected onAddOnExpansionChange(entryId: number, expanded: boolean): void {
    if (expanded) {
      this.expandedAddOnIdChange.emit(entryId);
    } else if (this.expandedAddOnId() === entryId) {
      this.expandedAddOnIdChange.emit(null);
    }
  }
}
