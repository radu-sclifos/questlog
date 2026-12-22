import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

interface Breadcrumb {
  url: string;
  name: string;
}

@Component({
  selector: 'app-catalog-breadcrumbs',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  templateUrl: './catalog-breadcrumbs.html',
})
export class CatalogBreadcrumbs {
  private readonly location = inject(Location);
  readonly kind = input.required<'game' | 'company'>();
  readonly page = input.required<{ id: number; name: string }>();

  // Only links within the catalog carry the trail to the next history entry.
  readonly linkState = computed(() => {
    const { id, name } = this.page();
    const url = '/' + this.kind() + '/' + id;
    const state = this.location.getState() as { catalogTrail?: Breadcrumb[] } | null;
    const trail = state?.catalogTrail ?? [];
    const index = trail.findIndex(item => item.url === url);
    const previous = index < 0 ? trail : trail.slice(0, index);
    return { catalogTrail: [...previous, { url, name }] };
  });

  protected readonly visible = computed(() => {
    const trail = this.linkState().catalogTrail;
    return trail.length > 4 ? [trail[0], null, ...trail.slice(-2)] : trail;
  });
}
