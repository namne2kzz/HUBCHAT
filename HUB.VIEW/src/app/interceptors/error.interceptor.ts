import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { ToastrService } from 'ngx-toastr';
import { catchError, tap, throwError } from 'rxjs';
import { StorageService } from '../core/services/storage.service';
import { StorageKeys } from '../core/constants/storage-keys.constant';
import { ConfigService } from '../core/services/config.service';
import { NavigationService } from '../core/services/navigation.service';
import { SKIP_ERROR_TOAST } from '../core/http/http-context';
import { ServerHealthService } from '../core/services/server-health.service';

/**
 * Handles HTTP errors globally.
 * 401 → clears the stale session and redirects to DASHBOARD login (HUB has no own login).
 * Other errors → surface a toast.
 * 5xx / no-response → feed {@link ServerHealthService}, which raises the connection banner.
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const toastr     = inject(ToastrService);
  const storage    = inject(StorageService);
  const config     = inject(ConfigService);
  const navigation = inject(NavigationService);
  const health     = inject(ServerHealthService);

  return next(req).pipe(
    // Only a real response clears the outage — upload progress events also come through here
    // and would otherwise reset the count before the server had answered anything.
    tap(e => { if (e instanceof HttpResponse) health.recordSuccess(); }),
    catchError((err: HttpErrorResponse) => {
      if (err.status === 0 || err.status >= 500) health.recordFailure();
      else health.recordSuccess();

      if (err.status === 401) {
        storage.remove(StorageKeys.accessToken);
        storage.remove(StorageKeys.refreshToken);
        storage.remove(StorageKeys.userProfile);
        const returnUrl = encodeURIComponent(navigation.currentUrl());
        navigation.goTo(`${config.dashboardUrl}/login?returnUrl=${returnUrl}`);
        return throwError(() => err);
      }

      const message =
        err.error?.detail ??
        err.error?.title ??
        err.message ??
        'An unexpected error occurred.';

      // Best-effort requests opt out of the toast — they handle failure themselves.
      if (err.status !== 0 && !req.context.get(SKIP_ERROR_TOAST)) {
        toastr.error(message, `Error ${err.status}`);
      }

      return throwError(() => err);
    })
  );
};
