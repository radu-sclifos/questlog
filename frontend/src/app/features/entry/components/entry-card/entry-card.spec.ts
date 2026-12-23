import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { Entry, EntryStatus } from '../../models/entry';
import { EntryCard } from './entry-card';

describe('EntryCard', () => {
  const entry: Entry = {
    id: 1,
    game: { id: 2, name: 'Zelda', coverImageId: null },
    platform: null,
    score: null,
    notes: null,
    status: EntryStatus.UNPLAYED,
    ownership: null,
    playtime: null,
    achievementsUnlocked: null,
    amountSpent: null,
    achievementsTotal: null,
  };

  it('shows the euro amount only when provided, including zero', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(EntryCard);
    fixture.componentRef.setInput('entry', entry);
    fixture.componentRef.setInput('expanded', true);
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent).not.toContain('Amount spent');
    fixture.componentRef.setInput('entry', { ...entry, amountSpent: 0 });
    await fixture.whenStable();
    expect(root.textContent).toContain('Amount spent');
    expect(root.textContent).toContain('€0.00');
  });

  it.each([null, '', '  \n '])('omits the notes section for %j', async (notes) => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(EntryCard);
    fixture.componentRef.setInput('entry', { ...entry, notes });
    fixture.componentRef.setInput('expanded', true);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('section')).toBeNull();
  });

  it('renders only inline emphasis and keeps unsupported syntax and HTML as text', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(EntryCard);
    const notes = '**Bold** and *italic*\n~~Done~~\n# Heading\n* List\n**unfinished\n<img src="x">';
    fixture.componentRef.setInput('entry', { ...entry, notes });
    await fixture.whenStable();
    const root: HTMLElement = fixture.nativeElement;
    root.querySelector<HTMLButtonElement>('[title="Show entry details"]')!.click();
    await fixture.whenStable();

    const content = root.querySelector('section p')!;
    expect(content.querySelector('strong')?.textContent).toBe('Bold');
    expect(content.querySelector('em')?.textContent).toBe('italic');
    expect(content.querySelector('s')?.textContent).toBe('Done');
    expect(content.querySelector('img, ul, h1')).toBeNull();
    expect(content.textContent).toBe('Bold and italic\nDone\n# Heading\n* List\n**unfinished\n<img src="x">');
  });
});
