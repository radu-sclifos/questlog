import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, inject, input, signal, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize } from 'rxjs';
import { AuthService } from '../../../auth/services/auth.service';
import { ToastService } from '../../../../shared/toast/toast.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-change-password',
  imports: [ReactiveFormsModule],
  templateUrl: './change-password.html',
})
export class ChangePassword {
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  readonly username = input.required<string>();

  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly form = inject(FormBuilder).nonNullable.group(
    {
      currentPassword: ['', Validators.required],
      newPassword: [
        '',
        [
          Validators.required,
          (control: AbstractControl<string>) => {
            const password = control.value;
            return [...password].length < 6 || new TextEncoder().encode(password).length > 72
              ? { passwordLength: true }
              : null;
          },
        ],
      ],
      confirmation: ['', Validators.required],
    },
    {
      validators: (form) => {
        const current = form.get('currentPassword')?.value;
        const next = form.get('newPassword')?.value;
        const confirmation = form.get('confirmation')?.value;
        if (next && next === current) return { unchanged: true };
        return confirmation && confirmation !== next ? { mismatch: true } : null;
      },
    },
  );

  protected save(): void {
    if (this.saving()) return;

    this.error.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const { currentPassword, newPassword } = this.form.getRawValue();
    this.saving.set(true);
    this.auth
      .changePassword(currentPassword, newPassword)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.saving.set(false)),
      )
      .subscribe({
        next: () => {
          this.form.reset();
          this.toast.success('Password changed.');
        },
        error: (error: unknown) => {
          const status = error instanceof HttpErrorResponse ? error.status : 0;
          if (status === 401 || status === 429) return;
          this.error.set(
            status === 422
              ? 'Your current password is incorrect.'
              : status === 409
                ? 'Your password changed during this request. Enter your current password and try again.'
                : 'Unable to change your password. Please try again.',
          );
        },
      });
  }
}
