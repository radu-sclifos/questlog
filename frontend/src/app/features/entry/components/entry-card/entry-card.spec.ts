import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { Entry, EntryStatus } from '../../models/entry';
import { EntryCard } from './entry-card';

describe('EntryCard notes', () => {
  it('renders only inline emphasis and keeps unsupported syntax and HTML as text', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(EntryCard);
    const notes = '**Bold** and *italic*\n~~Done~~\n# Heading\n* List\n**unfinished\n<img src="x">';
    const entry: Entry = {
      id: 1,
      game: { id: 2, name: 'Zelda', coverImageId: null },
      platform: null,
      score: null,
      notes,
      status: EntryStatus.UNPLAYED,
      ownership: null,
      playtime: null,
      achievementsUnlocked: null,
      achievementsTotal: null,
    };
    fixture.componentRef.setInput('entry', entry);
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
