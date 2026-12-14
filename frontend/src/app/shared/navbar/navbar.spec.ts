import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authInterceptor } from '../../features/auth/auth.interceptor';
import { AuthService } from '../../features/auth/services/auth.service';
import { Navbar } from './navbar';

describe('Navbar search access', () => {
  let fixture: ComponentFixture<Navbar>;
  let navbar: HTMLElement;
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [Navbar],
      providers: [
        provideRouter([]),
        provideHttpClient(withXhr(), withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    fixture = TestBed.createComponent(Navbar);
    navbar = fixture.nativeElement;
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('keeps guests on the current page without rendering either search control after a 401', async () => {
    const navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const session = firstValueFrom(auth.initializeSession());
    http.expectOne('/api/me').flush(null, { status: 401, statusText: 'Unauthorized' });
    await session;
    await fixture.whenStable();

    expect(navigateByUrl).not.toHaveBeenCalled();
    expect(navbar.querySelector('app-navbar-search')).toBeNull();
    expect(navbar.querySelector('.navbar-search-toggle')).toBeNull();
    expect(navbar.querySelector('a[href="/login"]')?.textContent).toContain('Sign in');
  });

  it('renders both search controls while a user is signed in and removes them when the session clears', async () => {
    const session = firstValueFrom(auth.initializeSession());
    http.expectOne('/api/me').flush({ username: 'player', displayName: 'Player' });
    await session;
    fixture.detectChanges();
    await fixture.whenStable();
    http.expectOne('/api/users/player/profile').flush({ avatarRevision: null });

    expect(navbar.querySelector('app-navbar-search')).not.toBeNull();
    expect(navbar.querySelector('.navbar-search-toggle')).not.toBeNull();

    auth.clearSession();
    await fixture.whenStable();
    expect(navbar.querySelector('app-navbar-search')).toBeNull();
    expect(navbar.querySelector('.navbar-search-toggle')).toBeNull();
  });
});
