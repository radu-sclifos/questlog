import {
  HttpClient,
  HttpErrorResponse,
  HttpInterceptorFn,
  HttpRequest,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { switchMap, tap } from 'rxjs';
import { ToastService } from '../../shared/toast/toast.service';
import { AuthService } from './services/auth.service';

interface CsrfToken {
  headerName: string;
  token: string;
}

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  if (!request.url.startsWith('/api/')) {
    return next(request);
  }

  const httpClient = inject(HttpClient);
  const authService = inject(AuthService);
  const router = inject(Router);
  const toast = inject(ToastService);
  const publicPlatforms = request.method === 'GET' && request.url === '/api/entries/library/platforms';
  const publicSearch = request.method === 'POST' && (
    request.url === '/api/entries/search' ||
    request.url === '/api/entries/library/search' ||
    /^\/api\/entries\/library\/\d+\/add-ons$/.test(request.url)
  );
  const safeMethod = ['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  // Observe the request sent here
  // The separate CSRF request runs through its own interceptor
  const send = (outgoing: HttpRequest<unknown>) =>
    next(outgoing).pipe(
      tap({
        error: (error: unknown) => {
          if (error instanceof HttpErrorResponse && error.status === 429) {
            const seconds = Number(error.headers.get('Retry-After'));
            const wait =
              Number.isSafeInteger(seconds) && seconds > 0
                ? `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`
                : 'a moment';
            toast.warning(`Too many requests. Wait ${wait} before trying again.`);
          }
        },
      }),
    );
  // obtain a fresh token for each mutation including after login/logout rotate it
  const response =
    safeMethod || publicSearch
      ? send(request)
      : httpClient
          .get<CsrfToken>('/api/auth/csrf')
          .pipe(
            switchMap((csrf) =>
              send(request.clone({ setHeaders: { [csrf.headerName]: csrf.token } })),
            ),
          );

  return response.pipe(
    tap({
      error: (error: unknown) => {
        if (
          error instanceof HttpErrorResponse &&
          error.status === 401 &&
          !publicSearch &&
          !publicPlatforms &&
          request.url !== '/api/auth/login' &&
          request.url !== '/api/me'
        ) {
          authService.clearSession();
          void router.navigateByUrl('/login');
        }
      },
    }),
  );
};
