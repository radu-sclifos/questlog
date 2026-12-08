import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, PRIMARY_OUTLET, Router, UrlTree } from '@angular/router';
import { finalize } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { Logo } from '../../../../shared/logo/logo';

import { EntryStatusBadge } from '../../../entry/components/entry-status-badge/entry-status-badge';
import { EntryStatus } from '../../../entry/models/entry';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-login',
  imports: [ReactiveFormsModule, EntryStatusBadge, Logo],
  templateUrl: './login.html',
  styleUrl: './login.scss',
})
export class Login {
  protected readonly entryStatus = EntryStatus;
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly fb = inject(FormBuilder);

  protected readonly form = this.fb.nonNullable.group({
    username: ['', [Validators.required, Validators.pattern(/\S/)]],
    password: ['', Validators.required],
  });
  protected readonly submitting = signal(false);
  protected readonly showPassword = signal(false);
  protected readonly errorMessage = signal<string | null>(
    this.route.snapshot.queryParamMap.get('reason') === 'unavailable'
      ? 'QuestLog is temporarily unavailable. Please try signing in again.' : null,
  );

  protected submit(): void {
    if (this.submitting()) {
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.errorMessage.set(null);
    this.submitting.set(true);
    const { username, password } = this.form.getRawValue();

    this.auth.login(username.trim(), password).pipe(
      finalize(() => this.submitting.set(false)),
    ).subscribe({
      next: (user) => {
        this.form.controls.password.reset();
        const destination = this.returnDestination() ?? this.router.createUrlTree(['/list', user.username]);
        void this.router.navigateByUrl(destination);
      },
      error: (error: unknown) => {
        const status = error instanceof HttpErrorResponse ? error.status : 0;
        if (status === 429) {
          // The interceptor already shows the wait time
          return;
        }
        this.errorMessage.set(status === 401
          ? 'Incorrect username or password, or your account is disabled.'
          : status === 403
            ? 'Your sign-in session could not be verified. Please try again.'
            : 'Unable to reach QuestLog. Please try again in a moment.');
      },
    });
  }

  private returnDestination(): UrlTree | null {
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    if (!returnUrl?.startsWith('/') || returnUrl.startsWith('//')) {
      return null;
    }

    const tree = this.router.parseUrl(returnUrl);
    const primary = tree.root.children[PRIMARY_OUTLET];
    if (!primary || Object.keys(tree.root.children).length !== 1 || primary.hasChildren() || primary.segments.length !== 2) {
      return null;
    }

    const [section, target] = primary.segments;
    if (section.path === 'settings' && target.path === 'profile') {
      return tree;
    }
    if (section.path === 'list' || section.path === 'user') {
      return target.path.trim() ? tree : null;
    }
    if (section.path === 'game' || section.path === 'company') {
      const id = Number(target.path);
      return /^\d+$/.test(target.path) && Number.isSafeInteger(id) && id > 0 ? tree : null;
    }
    return null;
  }
}
