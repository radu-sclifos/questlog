import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, input, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize } from 'rxjs';
import { AuthService } from '../../../auth/services/auth.service';
import { ToastService } from '../../../../shared/toast/toast.service';
import { PublicProfile } from '../../models/public-profile';
import { avatarUrl, initials } from '../../utils/profile-image';
import { ProfileService } from '../../services/profile.service';

@Component({
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-profile-editor',
  imports: [ReactiveFormsModule],
  templateUrl: './profile-editor.html',
})
export class ProfileEditor implements OnInit {
  private readonly profiles = inject(ProfileService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);
  readonly profile = input.required<PublicProfile>();
  protected readonly revision = signal<string | null>(null);

  protected readonly saving = signal(false);
  protected readonly uploading = signal(false);
  readonly busy = computed(() => this.saving() || this.uploading());

  protected readonly selectedFile = signal<File | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly photoError = signal<string | null>(null);
  protected readonly imageFailed = signal(false);
  protected readonly preview = signal<string | null>(null);
  protected readonly imageUrl = computed(
    () => this.preview() ?? avatarUrl(this.profile().username, this.revision()),
  );
  protected readonly initials = initials;
  protected readonly displayName = computed(
    () => this.auth.user()?.displayName ?? this.profile().displayName,
  );

  protected readonly form = new FormGroup({
    displayName: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/\S/), Validators.maxLength(100)],
    }),
    bio: new FormControl('', {
      nonNullable: true,
      validators: Validators.maxLength(300),
    }),
  });

  constructor() {
    this.destroyRef.onDestroy(() => this.clearPreview());
  }

  ngOnInit(): void {
    const profile = this.profile();
    this.revision.set(profile.avatarRevision);
    this.form.reset({ displayName: profile.displayName, bio: profile.bio ?? '' });
  }

  protected choosePhoto(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';

    if (!file || this.busy()) {
      return;
    }

    this.photoError.set(null);
    if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 2560 * 1024 || !file.size) {
      this.photoError.set('Choose a PNG or JPEG image up to 2.5 MB.');
      return;
    }
    this.clearPreview();
    this.selectedFile.set(file);
    // Create a temporary preview of the profile picture
    this.preview.set(URL.createObjectURL(file));
    this.imageFailed.set(false);
  }

  // Clear the temporary preview of the profile picture
  protected clearPreview(): void {
    const url = this.preview();
    if (url) {
      URL.revokeObjectURL(url);
      this.imageFailed.set(false);
    }
    this.preview.set(null);
    this.selectedFile.set(null);
  }

  protected upload(): void {
    const file = this.selectedFile();
    if (!file || this.busy()) {
      return;
    }
    this.uploading.set(true);
    this.photoError.set(null);

    this.profiles
      .uploadAvatar(file)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.uploading.set(false)),
      )
      .subscribe({
        next: ({ revision }) => {
          this.revision.set(revision);
          this.clearPreview();
          this.imageFailed.set(false);
          this.toast.success('Profile picture updated.');
        },
        error: (error: unknown) =>
          this.photoError.set(
            error instanceof HttpErrorResponse && [400, 413].includes(error.status)
              ? 'Choose a valid PNG or JPEG up to 2.5 MB and 16 megapixels.'
              : 'Unable to upload your picture. Please try again.',
          ),
      });
  }

  protected removePhoto(): void {
    if (this.busy()) {
      return;
    }
    this.uploading.set(true);
    this.photoError.set(null);

    this.profiles
      .removeAvatar()
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.uploading.set(false)),
      )
      .subscribe({
        next: () => {
          this.clearPreview();
          this.revision.set(null);
          this.toast.success('Profile picture removed.');
        },
        error: () => this.photoError.set('Unable to remove your picture. Please try again.'),
      });
  }

  protected save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.busy() || this.selectedFile()) {
      return;
    }

    this.saving.set(true);
    this.error.set(null);
    const { displayName, bio } = this.form.getRawValue();
    const normalizedBio = bio.trim();

    this.auth
      .updateProfile(displayName.trim(), normalizedBio || null)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.saving.set(false)),
      )
      .subscribe({
        next: (user) => {
          this.form.reset({ displayName: user.displayName, bio: normalizedBio });
          this.toast.success('Profile updated.');
        },
        error: () => this.error.set('Unable to save your profile. Please try again.'),
      });
  }
}
