import { Component, computed, ElementRef, inject, input, OnDestroy, signal, viewChild } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';

type Value = string | number | null;
export interface SelectOption {
  value: Value;
  label: string;
}

@Component({
  selector: 'app-select',
  templateUrl: './select.html',
  host: { class: 'block min-w-0' },
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: Select, multi: true }],
})
export class Select implements ControlValueAccessor, OnDestroy {
  readonly controlId = input.required<string>();
  readonly options = input.required<readonly SelectOption[]>();
  readonly unavailable = input(false);
  readonly compact = input(false);
  readonly highlighted = input(false);

  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');
  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');
  private listeners?: AbortController;
  private prefix = '';
  private lastKey = 0;

  protected readonly value = signal<Value>(null);
  protected readonly selected = computed(() => this.options().find(item => item.value === this.value()));
  protected readonly disabled = signal(false);
  protected readonly active = signal(-1);
  protected readonly open = signal(false);
  private change = (_: Value) => {};
  protected touched = () => {};

  writeValue(value: Value): void {
    this.value.set(value);
    this.close();
  }

  registerOnChange(fn: (value: Value) => void): void {
    this.change = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.touched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
    if (disabled) this.close();
  }

  protected toggle(): void {
    if (this.open()) return this.close();
    if (this.unavailable() || this.disabled() || !this.options().length) return;

    this.trigger().nativeElement.focus({ preventScroll: true });
    const panel = this.panel().nativeElement;
    panel.showPopover?.();
    this.open.set(true);
    this.position();
    this.highlight(Math.max(0, this.options().findIndex(item => item.value === this.value())));

    this.listeners = new AbortController();
    const { signal } = this.listeners;
    const outside = (event: Event) => {
      if (!this.host.nativeElement.contains(event.target as Node)) this.close();
    };
    document.addEventListener('pointerdown', outside, { capture: true, signal });
    document.addEventListener('focusin', outside, { signal });
    window.addEventListener('resize', this.position, { signal });
    window.addEventListener('scroll', event => {
      if (event.target !== panel) this.close();
    }, { capture: true, signal });
    panel.closest('dialog')?.addEventListener('close', () => this.close(), { signal });
  }

  // A top-layer popover escapes the editor's scroll container.
  private readonly position = () => {
    const rect = this.trigger().nativeElement.getBoundingClientRect();
    const panel = this.panel().nativeElement;
    const width = Math.min(innerWidth - 16, Math.max(rect.width, this.compact() ? 128 : 0));
    panel.style.width = width + 'px';
    panel.style.left = Math.max(8, Math.min(rect.left, innerWidth - width - 8)) + 'px';
    const below = innerHeight - rect.bottom - 16;
    const above = rect.top - 16;
    const flip = below < Math.min(panel.scrollHeight + 2, 384) && above > below;
    panel.style.maxHeight = Math.min(384, Math.max(0, flip ? above : below)) + 'px';
    panel.style.top = (flip ? rect.top - panel.offsetHeight - 8 : rect.bottom + 8) + 'px';
  };

  private highlight(index: number): void {
    this.active.set(index);
    this.panel().nativeElement.children[index]?.scrollIntoView?.({ block: 'nearest' });
  }

  protected choose(item: SelectOption): void {
    this.close();
    this.trigger().nativeElement.focus({ preventScroll: true });
    if (item.value !== this.value()) {
      this.value.set(item.value);
      this.change(item.value);
    }
  }

  protected keydown(event: KeyboardEvent): void {
    if (this.disabled() || this.unavailable() || event.ctrlKey || event.metaKey) return;
    const key = event.key;
    if (key === 'Tab') return this.close();
    const items = this.options();
    if (!items.length) return;
    if (key === 'Escape' && this.open()) {
      this.close();
    } else if (key === 'Enter' || key === ' ') {
      if (this.open()) this.choose(items[this.active()]);
      else this.toggle();
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
      if (!this.open()) this.toggle();
      else if (key === 'ArrowDown') this.highlight(Math.min(items.length - 1, this.active() + 1));
      else if (key === 'ArrowUp') this.highlight(Math.max(0, this.active() - 1));
      if (key === 'Home') this.highlight(0);
      if (key === 'End') this.highlight(items.length - 1);
    } else if (key.length === 1 && !event.altKey) {
      if (!this.open()) this.toggle();
      this.prefix = (event.timeStamp - this.lastKey < 700 ? this.prefix : '') + key.toLowerCase();
      this.lastKey = event.timeStamp;
      const match = items.findIndex(item => item.label.toLowerCase().startsWith(this.prefix));
      if (match >= 0) this.highlight(match);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  private close(): void {
    if (!this.open()) return;
    this.listeners?.abort();
    this.panel().nativeElement.hidePopover?.();
    this.open.set(false);
    this.prefix = '';
  }

  ngOnDestroy(): void {
    this.listeners?.abort();
  }
}
