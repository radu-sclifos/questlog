import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { expect, it, vi } from 'vitest';
import { AuthService } from '../../../auth/services/auth.service';
import { Preferences } from './preferences';

it('adds each platform once, reorders, removes and updates the session after saving', async () => {
  TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
  const http = TestBed.inject(HttpTestingController);
  const auth = TestBed.inject(AuthService);
  auth.initializeSession().subscribe();
  const preferences = { status: null, ownership: 'OWN', platformIds: [1] };
  http.expectOne('/api/me').flush({ username: 'player', displayName: 'Player', preferences });

  const fixture = TestBed.createComponent(Preferences);
  const root: HTMLElement = fixture.nativeElement;
  http.expectOne('/api/me/preferences/platforms').flush([
    { id: 1, name: 'PC' }, { id: 2, name: 'Switch' }, { id: 3, name: 'Xbox' },
  ]);
  await fixture.whenStable();
  const click = async (selector: string) => {
    root.querySelector<HTMLButtonElement>(selector)!.click();
    await fixture.whenStable();
  };
  for (const name of ['Switch', 'Xbox']) {
    await click('#add-platform');
    const choices = [...root.querySelectorAll<HTMLButtonElement>('#add-platform + div button')];
    expect(choices.some(button => button.textContent.trim() === 'PC')).toBe(false);
    choices.find(button => button.textContent.trim() === name)!.click();
    await fixture.whenStable();
  }
  await click('li:nth-child(2) [title="Move up"]');
  const list = root.querySelector('ol')!;
  expect(list.firstElementChild?.textContent).toContain('Switch');
  // jsdom has no layout or pointer capture. Simulate dragging Xbox above Switch.
  list.setPointerCapture = vi.fn();
  const hitTest = Object.getOwnPropertyDescriptor(document, 'elementFromPoint');
  try {
    document.elementFromPoint = () => list.firstElementChild;
    const handle = list.querySelector('li:last-child [title="Drag to reorder"]')!;
    handle.dispatchEvent(new PointerEvent('pointerdown', { isPrimary: true, button: 0 }));
    list.dispatchEvent(new PointerEvent('pointermove', { isPrimary: true }));
    list.dispatchEvent(new PointerEvent('lostpointercapture'));
    await fixture.whenStable();
    expect(list.firstElementChild?.textContent).toContain('Xbox');
  } finally {
    if (hitTest) Object.defineProperty(document, 'elementFromPoint', hitTest);
    else Reflect.deleteProperty(document, 'elementFromPoint');
  }
  await click('li:first-child [title="Remove platform"]');
  await click('button[type="submit"]');
  const request = http.expectOne('/api/me/preferences');
  expect(request.request.method).toBe('PUT');
  expect(request.request.body).toEqual({ ...preferences, platformIds: [2, 1] });
  expect(auth.user()?.preferences).toEqual(preferences);
  request.flush(null, { status: 204, statusText: 'No Content' });
  expect(auth.user()?.preferences?.platformIds).toEqual([2, 1]);
  http.verify();
});
