import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { Entry, EntryOwnership, EntryStatus } from '../../models/entry';
import { EntrySearchCriteria } from '../../models/entry-search-criteria';
import { EntryService } from '../../services/entry.service';
import { LibraryGroup } from './library-group';

function entry(id: number, name: string): Entry {
  return {
    id,
    game: { id, name, coverImageId: null },
    platform: { id: 1, name: 'PC' },
    score: 9,
    notes: 'A **memorable** level.',
    status: EntryStatus.COMPLETED,
    ownership: EntryOwnership.OWN,
    playtime: 4,
    achievementsUnlocked: 2,
    amountSpent: null,
    achievementsTotal: 3,
  };
}

@Component({
  imports: [LibraryGroup],
  template: `
    <app-library-group [group]="baseGame" [criteria]="criteria" [canEdit]="true"
                       [expandedAddOnId]="expanded()"
                       (expandedAddOnIdChange)="expanded.set($event)" />
    <app-library-group [group]="contextGame" [criteria]="criteria"
                       [expandedAddOnId]="expanded()"
                       (expandedAddOnIdChange)="expanded.set($event)" />
  `,
})
class TestLibrary {
  readonly criteria = new EntrySearchCriteria('owner');
  readonly expanded = signal<number | null>(null);
  readonly baseGame = { entry: entry(1, 'Base game'), entryMatches: true, addOnCount: 2, addOns: null };
  readonly contextGame = {
    entry: entry(4, 'Another base game'),
    entryMatches: false,
    addOnCount: 1,
    addOns: [entry(5, 'Matching DLC')],
  };
}

describe('LibraryGroup', () => {
  it('fetches all add-ons once on first opening and shows context matches immediately', async () => {
    const getAddOns = vi.fn(() => of([entry(2, 'First DLC'), entry(3, 'Second DLC')]));
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: EntryService, useValue: { getAddOns } }],
    });
    const fixture = TestBed.createComponent(TestLibrary);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    const group = root.querySelector('app-library-group')!;
    const footer = group.querySelector<HTMLButtonElement>('button[entryFooter]')!;
    expect(group.querySelectorAll('app-entry-card')).toHaveLength(1);
    expect(footer.closest('article')).toBe(group.querySelector('article'));
    expect(root.textContent).toContain('Matching DLC');
    expect(getAddOns).not.toHaveBeenCalled();

    footer.click();
    await fixture.whenStable();
    expect(group.querySelectorAll('app-entry-card')).toHaveLength(3);
    expect(getAddOns).toHaveBeenCalledExactlyOnceWith(1, fixture.componentInstance.criteria);
    footer.click();
    await fixture.whenStable();
    expect(group.querySelectorAll('app-entry-card')).toHaveLength(1);
    footer.click();
    await fixture.whenStable();
    expect(getAddOns).toHaveBeenCalledTimes(1);
    expect(group.querySelectorAll('app-entry-card')).toHaveLength(3);
  });

  it('keeps only one add-on expanded across groups and retains the standard entry details', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: EntryService, useValue: { getAddOns: () => of([entry(2, 'First DLC'), entry(3, 'Second DLC')]) } },
      ],
    });
    const fixture = TestBed.createComponent(TestLibrary);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    root.querySelector<HTMLButtonElement>('button[entryFooter]')!.click();
    await fixture.whenStable();

    const open = async (id: number) => {
      const panel = root.querySelector<HTMLElement>(`#entry-details-${id}`)!;
      panel.closest('article')!.querySelector<HTMLButtonElement>('.entry-card__toggle button')!.click();
      await fixture.whenStable();
      return panel;
    };
    const baseGame = await open(1);
    const first = await open(2);
    expect(first.hidden).toBe(false);
    expect(first.querySelector('strong')?.textContent).toBe('memorable');
    expect(first.textContent).toContain('PC');
    expect(first.textContent).toContain('4 hours');
    expect(first.textContent).toContain('2 / 3');
    expect(first.textContent).toContain('Edit');
    expect(first.textContent).toContain('Delete');

    const second = await open(3);
    expect(first.hidden).toBe(true);
    expect(second.hidden).toBe(false);
    const anotherGroup = await open(5);
    expect(second.hidden).toBe(true);
    expect(anotherGroup.hidden).toBe(false);
    expect(baseGame.hidden).toBe(false);
  });
});
