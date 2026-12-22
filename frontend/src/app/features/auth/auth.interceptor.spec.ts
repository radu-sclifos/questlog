import { HttpClient, provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastService } from '../../shared/toast/toast.service';
import { authInterceptor } from './auth.interceptor';

describe('API rate limit feedback', () => {
  let client: HttpClient;
  let http: HttpTestingController;
  let toast: ToastService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withXhr(), withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
    toast = TestBed.inject(ToastService);
  });

  afterEach(() => http.verify());

  it('keeps guests on the library if the public platform request returns 401', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const url = '/api/entries/library/platforms';
    const error = expect(firstValueFrom(client.get(url, { params: { username: 'player' } })))
      .rejects.toMatchObject({ status: 401 });
    http.expectOne(url + '?username=player').flush(null, { status: 401, statusText: 'Unauthorized' });
    await error;
    expect(navigate).not.toHaveBeenCalled();
  });

  it('shows the remaining wait for public search without redirecting', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
    const error = expect(firstValueFrom(client.post('/api/entries/search', {})))
      .rejects.toMatchObject({ status: 429 });
    http.expectOne('/api/entries/search').flush(null, {
      status: 429,
      statusText: 'Too Many Requests',
      headers: { 'Retry-After': '12' },
    });
    await error;
    expect(toast.toasts().map(({ message }) => message)).toEqual([
      'Too many requests. Wait 12 seconds before trying again.',
    ]);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('shows one warning when obtaining a CSRF token fails and skips the write', async () => {
    const error = expect(firstValueFrom(client.post('/api/auth/login', null)))
      .rejects.toMatchObject({ status: 429 });
    http.expectOne('/api/auth/csrf').flush(null, { status: 429, statusText: 'Too Many Requests' });
    await error;
    http.expectNone('/api/auth/login');
    expect(toast.toasts().map(({ message }) => message)).toEqual([
      'Too many requests. Wait a moment before trying again.',
    ]);
  });
});
