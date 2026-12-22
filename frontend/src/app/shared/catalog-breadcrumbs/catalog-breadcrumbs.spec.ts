import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { provideRouter, RouterLink } from '@angular/router';
import { By } from '@angular/platform-browser';
import { describe, expect, it } from 'vitest';
import { CatalogBreadcrumbs } from './catalog-breadcrumbs';

describe('CatalogBreadcrumbs', () => {
  function setup() {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(CatalogBreadcrumbs);
    const location = TestBed.inject(Location);
    const root: HTMLElement = fixture.nativeElement;

    function visit(kind: 'game' | 'company', id: number, name: string, state: unknown = null) {
      location.go('/' + kind + '/' + id, '', state);
      fixture.componentRef.setInput('kind', kind);
      fixture.componentRef.setInput('page', { id, name });
      fixture.detectChanges();
      return fixture.componentInstance.linkState();
    }

    return { fixture, root, visit };
  }

  it('starts on the second page and distinguishes companies from games with the same ID', () => {
    const { fixture, root, visit } = setup();
    const first = visit('game', 1, 'Celeste');
    expect(root.querySelector('nav')).toBeNull();
    visit('company', 1, 'Studio', first);
    expect(root.querySelector('a')?.getAttribute('href')).toBe('/game/1');
    expect(root.querySelector('li:last-child')?.textContent?.trim()).toBe('Studio');
    const link = fixture.debugElement.query(By.directive(RouterLink)).injector.get(RouterLink);
    visit('game', 1, 'Celeste', link.state);
    expect(root.querySelector('nav')).toBeNull();
  });

  it('collapses long trails, trims loops and starts over on a fresh navigation', () => {
    const { root, visit } = setup();
    const a = visit('company', 1, 'A');
    const b = visit('game', 2, 'B', a);
    const c = visit('game', 3, 'C', b);
    const d = visit('company', 4, 'D', c);
    const e = visit('game', 5, 'E', d);
    const labels = () => Array.from(root.querySelectorAll('li'), li => li.textContent?.trim());
    expect(labels()).toEqual(['A', '…', 'D', 'E']);
    visit('game', 2, 'B', e);
    expect(labels()).toEqual(['A', 'B']);
    visit('game', 6, 'F');
    expect(labels()).toEqual([]);
  });
});
