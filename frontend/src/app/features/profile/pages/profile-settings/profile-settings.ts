import { ViewportScroller } from '@angular/common';
import { Component, computed, inject, signal, viewChild, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../../auth/services/auth.service';
import { ChangePassword } from '../../components/change-password/change-password';
import { ProfileEditor } from '../../components/profile-editor/profile-editor';
import { PublicProfile } from '../../models/public-profile';
import { ProfileService } from '../../services/profile.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-profile-settings',
  imports: [ChangePassword, ProfileEditor, RouterLink],
  templateUrl: './profile-settings.html',
})
export class ProfileSettings {

  private readonly profiles = inject(ProfileService);
  private readonly route = inject(ActivatedRoute);

  private readonly params = toSignal(this.route.queryParamMap);
  protected readonly user = inject(AuthService).user;
  protected readonly editor = viewChild(ProfileEditor);
  protected readonly profile = signal<PublicProfile | null>(null);
  protected readonly loadFailed = signal(false);
  protected readonly section = computed(() =>
    this.params()?.get('section') === 'security' ? 'security' : 'general',
  );

  constructor() {
    inject(ViewportScroller).scrollToPosition([0, 0]);

    const user = this.user();
    if (!user) {
      return;
    }

    this.profiles
      .get(user.username)
      .pipe(takeUntilDestroyed())
      .subscribe({
        next: (profile) => this.profile.set(profile),
        error: () => this.loadFailed.set(true),
      });
  }
}
