import Echo from 'laravel-echo';
import Pusher from 'pusher-js';

/**
 * Lazy, process-wide Echo instance for the Engineer Workspace.
 *
 * One socket per page: `getEcho()` memoises the instance so any number of
 * hook mounts (including React StrictMode's mount → unmount → remount) share
 * the same connection instead of opening one Pusher socket each. Failures are
 * memoised too, so a build without realtime credentials does not retry on
 * every render.
 *
 * The instance is never torn down here. A page navigation unloads the socket
 * with the document, and the collaboration hook owns everything channel
 * scoped (join / leave / unsubscribe) itself.
 */

export interface EchoUnavailable {
  echo: null;
  /** Human-readable reason collaboration is unavailable for this build. */
  reason: string;
}

export type EchoHandle = { echo: Echo<'pusher'>; reason: null } | EchoUnavailable;

let cached: EchoHandle | null = null;

/**
 * Laravel's `XSRF-TOKEN` cookie, read fresh for every authorization request.
 *
 * Same approach as `jsonRequest()` in lib/jsonRequest.ts. It has to be read
 * at request time rather than once at boot: the session token is rotated when
 * the session is regenerated, and a channel re-authorizes on every reconnect.
 */
function readXsrfToken(): string | null {
  const raw = document.cookie
    .split('; ')
    .find((cookie) => cookie.startsWith('XSRF-TOKEN='))
    ?.split('=')[1];
  if (!raw) return null;
  return decodeURIComponent(raw);
}

function buildEcho(): EchoHandle {
  const key = import.meta.env.VITE_PUSHER_APP_KEY;
  const cluster = import.meta.env.VITE_PUSHER_APP_CLUSTER;

  if (typeof key !== 'string' || key === '' || typeof cluster !== 'string' || cluster === '') {
    return {
      echo: null,
      reason:
        'Realtime collaboration is off: this build has no VITE_PUSHER_APP_KEY / VITE_PUSHER_APP_CLUSTER. ' +
        'Add them to the build environment to enable it.',
    };
  }

  return {
    echo: new Echo<'pusher'>({
      broadcaster: 'pusher',
      key,
      cluster,
      // Pusher is imported rather than read off `window` so the bundle stays
      // self-contained; Echo's own fallback only works with a script tag.
      Pusher,
      authEndpoint: '/broadcasting/auth',
      // `channelAuthorization` replaces Echo's deprecated `auth` / `authEndpoint`
      // pairing inside pusher-js, which is what buys us `headersProvider`: the
      // CSRF header is recomputed on every authorization instead of being
      // frozen at construction time. Without it a reconnect after a session
      // token rotation would fail the `web` middleware's CSRF check and the
      // presence handshake would 419.
      //
      // pusher-js issues this request with `Runtime.createXHR()` and never sets
      // `withCredentials`. That is not a gap: the endpoint is same-origin, and
      // same-origin XHR carries session cookies regardless (`withCredentials`
      // only governs cross-origin ones), so the `session` cookie arrives and
      // Laravel's `auth` guard resolves the user exactly as it does for any
      // other `/api` call.
      channelAuthorization: {
        transport: 'ajax',
        endpoint: '/broadcasting/auth',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
        headersProvider: () => {
          const token = readXsrfToken();
          return token ? { 'X-XSRF-TOKEN': token } : {};
        },
      },
    }),
    reason: null,
  };
}

/**
 * The shared Echo instance, creating it on first use.
 *
 * Returns a discriminated union rather than throwing so the collaboration hook
 * can surface `reason` as `subscriptionError` and carry on rendering a
 * single-user map instead of crashing the workspace.
 */
export function getEcho(): EchoHandle {
  cached ??= buildEcho();
  return cached;
}
