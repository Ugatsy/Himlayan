# Local Realtime Setup — Engineer Workspace presence

> Purpose: bring the collaboration presence channel up on a local dev machine.
> Companion to `docs/SESSION_STATUS.md` (working-tree snapshot).
> Written 2026-10-10 from a verified inspection of the tree — every claim below was
> checked against the files, not recalled.

---

## 0. Blockers found (read this first)

| # | Blocker | Evidence | Consequence |
|---|---|---|---|
| B1 | **`laravel/reverb` is not installed** | `composer show laravel/reverb` → *Package "laravel/reverb" not found*; no `laravel/reverb` entry in `composer.lock`; no `vendor/laravel/reverb`; `php artisan reverb:start --help` → *There are no commands defined in the "reverb" namespace* | There is no local WebSocket server. `php artisan reverb:start` cannot be run today. |
| B2 | **`.env` has no broadcast credentials at all** | `BROADCAST_CONNECTION=log` is the only broadcast key present; `PUSHER_APP_*`, `VITE_PUSHER_APP_*`, `REVERB_*`, `VITE_REVERB_*` are all **absent** | Nothing can sign a channel or open a socket. |
| B3 | **`log` driver cannot answer a presence handshake** | `vendor/.../Broadcasters/LogBroadcaster.php` implements `auth()` and `validAuthenticationResponse()` as **empty methods** | `POST /broadcasting/auth` returns an empty body → pusher-js rejects the response → subscription fails. |
| B4 | **The client is hard-wired to the Pusher driver** | `resources/js/lib/echo.ts`: `broadcaster: 'pusher'`, reads only `import.meta.env.VITE_PUSHER_APP_KEY` / `VITE_PUSHER_APP_CLUSTER`, passes no `wsHost`/`wsPort`/`forceTLS` | `VITE_REVERB_*` variables are **ignored by the current code**. Pointing it at a local Reverb needs a code change (§3.3). |

**Nothing in this file was executed as a change to `.env` — `.env` was read only.**

---

## 1. Server driver and client broadcaster must agree

| Setup | Server `BROADCAST_CONNECTION` | Client `broadcaster` in `echo.ts` | Client env vars the code actually reads | Works today? |
|---|---|---|---|---|
| Hosted Pusher free tier | `pusher` | `pusher` | `VITE_PUSHER_APP_KEY`, `VITE_PUSHER_APP_CLUSTER` | **Yes — only path that needs no code change** |
| Local Reverb (Pusher protocol) | `reverb` | would need `reverb` **or** `pusher` + `wsHost`/`wsPort` | `VITE_REVERB_*` (not read yet) | **No — package missing (B1) + code gap (B4)** |
| Dev box, no credentials | `log` / `null` | any | — | **No — auth is a no-op (B3)**; the header degrades to showing only the signed-in user |

The design is deliberately env-only: `config/broadcasting.php` already declares `reverb`,
`pusher`, `ably`, `log` and `null`, so the server side swaps drivers with one env line.
Only the browser side is currently fixed to `pusher`.

---

## 2. Option A — hosted Pusher (works with the code exactly as it is)

### 2.1 `.env`

```dotenv
BROADCAST_CONNECTION=pusher
PUSHER_APP_ID=your-app-id
PUSHER_APP_KEY=your-app-key
PUSHER_APP_SECRET=your-app-secret
PUSHER_APP_CLUSTER=ap1

# Vite inlines these at build/dev time — the browser needs them, not PHP.
VITE_PUSHER_APP_KEY="${PUSHER_APP_KEY}"
VITE_PUSHER_APP_CLUSTER="${PUSHER_APP_CLUSTER}"
```

`.env.example` ships exactly this block (lines 51-72) with `BROADCAST_CONNECTION=log`;
`.env.hostinger.example` ships it with `BROADCAST_CONNECTION=pusher` (lines 52-69).

### 2.2 Start

```powershell
php artisan serve          # APP_URL is http://192.168.100.123:8000 in .env
npm run dev                # Vite; picks up VITE_PUSHER_* from .env
```

No Reverb process is involved: the browser talks to Pusher's own WebSocket endpoint and
only the auth handshake goes through this app.

---

## 3. Option B — local Reverb (self-hosted, no third-party account)

### 3.1 Install (needs your approval — not run by this session)

```powershell
composer require laravel/reverb
php artisan reverb:install
```

`reverb:install` publishes `config/reverb.php` and appends the `REVERB_*` /
`VITE_REVERB_*` block to `.env`.

### 3.2 `.env` for local Reverb

```dotenv
BROADCAST_CONNECTION=reverb

REVERB_APP_ID=local-app-id
REVERB_APP_KEY=local-key
REVERB_APP_SECRET=local-secret
REVERB_HOST=0.0.0.0
REVERB_PORT=8080
REVERB_SCHEME=http

# Browser-side (Vite inlines these)
VITE_REVERB_APP_KEY="${REVERB_APP_KEY}"
VITE_REVERB_APP_HOST="localhost"
VITE_REVERB_APP_PORT="${REVERB_PORT}"
VITE_REVERB_APP_SCHEME="${REVERB_SCHEME}"
```

Matching `config/reverb.php` (produced by `reverb:install`, verify after installing):

```php
'apps' => [
    'local' => [
        'id' => env('REVERB_APP_ID'),
        'key' => env('REVERB_APP_KEY'),
        'secret' => env('REVERB_APP_SECRET'),
    ],
],
'options' => [
    'host' => env('REVERB_HOST', '0.0.0.0'),
    'port' => env('REVERB_PORT', 8080),
    'scheme' => env('REVERB_SCHEME', 'http'),
    'useTLS' => env('REVERB_SCHEME', 'http') === 'https',
],
```

### 3.3 **Required client change — currently missing**

`resources/js/lib/echo.ts` does not read any `VITE_REVERB_*` variable and passes no
WebSocket endpoint, so step 3.2 alone will not connect. Either:

- **A. Reverb in Pusher-compatible mode (smallest diff)** — keep `broadcaster: 'pusher'`
  and add the endpoint options:

  ```ts
  new Echo<'pusher'>({
    broadcaster: 'pusher',
    key: import.meta.env.VITE_REVERB_APP_KEY,
    wsHost: import.meta.env.VITE_REVERB_APP_HOST,   // localhost
    wsPort: Number(import.meta.env.VITE_REVERB_APP_PORT), // 8080
    wssPort: Number(import.meta.env.VITE_REVERB_APP_PORT),
    forceTLS: import.meta.env.VITE_REVERB_APP_SCHEME === 'https',
    enabledTransports: ['ws', 'wss'],
    // …existing Pusher import, authEndpoint, channelAuthorization
  })
  ```

  and widen the guard at `echo.ts:48` so it accepts `VITE_REVERB_APP_KEY` **or**
  `VITE_PUSHER_APP_KEY`.

- **B. Native Reverb broadcaster** — `broadcaster: 'reverb'` with `VITE_REVERB_APP_*`
  (requires a Reverb-aware Echo build; `laravel-echo@2.6.1` + `pusher-js@8.6.0` are the
  versions currently installed).

This change is **out of scope for this session** (it needs your go-ahead) and has not been
made.

---

## 4. Commands to bring it up

```powershell
# Terminal 1 — app
php artisan serve

# Terminal 2 — assets
npm run dev

# Terminal 3 — only if Option B (Reverb) is installed
php artisan reverb:start --debug

# Optional: the scheduler (3 reminder commands only; presence needs no cron)
php artisan schedule:work
```

Do **not** run `npm run build` / `typecheck` / `lint` while the standing constraint holds —
`npm run dev` is the sanctioned asset path.

---

## 5. How to verify presence works

1. **Two users, two windows.** Sign in as an engineer in window 1 (e.g. Chrome) and as a
   *different* engineer or a super_admin in window 2 (e.g. a private window). Open
   `/engineer/workspace?cemeteryId=default-himlayan` in both.
2. **Browser console** — look for the Pusher connection opening and the presence channel
   subscribing. The channel name is `presence-engineer.cemetery.<cemeteryId>`, e.g.
   `presence-engineer.cemetery.default-himlayan`.
   - If collaboration is disabled you get no socket at all and the reason string
     *"Realtime collaboration is off: this build has no VITE_PUSHER_APP_KEY /
     VITE_PUSHER_APP_CLUSTER"* (that is `lib/echo.ts` short-circuiting on purpose).
   - A rejected handshake shows up as a subscription error and the header deliberately
     shows **only** the signed-in user — never a guessed roster.
3. **Server terminal**
   - Option A: no local terminal — use the Pusher dashboard → *Debug Console* and watch
     `channel_occupied` / `member_added`.
   - Option B: `reverb:start --debug` prints `channel:connected` and the presence
     `member_added` / `member_removed` lines.
4. **Navbar avatar stack** — window 1 must show self + the second user; the
   **collaborator panel** (click the stack) must list the peer with an `Online` pill and a
   `Live` status line. Switching window 2 to another route must remove it from window 1's
   stack (that is the `leaving` handler).
5. **Channel authorization sanity check without a browser**

   ```powershell
   php artisan channel:list        # should print engineer.cemetery.{cemeteryId}
   ```

---

## 6. KNOWN LIMITATIONS

Carried over from `docs/SESSION_STATUS.md` §6:

1. **§6.6 — cursors have no consumer and no idle-hiding.** `CURSOR_TTL`/`prune()` were
   removed with the session system; the cursor layer is now responsible for hiding idle
   pointers, but `useEngineerCursors()` is exported and **nothing subscribes to it yet**,
   so no cursor is rendered and `SessionCursor.updatedAt` is written but never read.
   Whispers are sent, received and stored — they just have no UI.
2. **§6.5 — no throttle on `/broadcasting/auth`.** The `workspace-sessions` rate limiter
   went with the session endpoints and nothing replaced it, so the presence handshake is
   unthrottled (it is session-authenticated and one request per reconnect, but it is not
   rate-limited).
3. **§6.4 — `docs/engineer-realtime-collaboration-audit.md` §11 still *proposes* a
   `workspace_sessions` table.** Only the top banner says it was built and removed; the
   body of §11 was left as a historical record and still recommends the design that was
   deleted.

Additional, for local runs:

4. **No server-side session, cron or queue — by design.** `php artisan schedule:list`
   shows only the 3 reminder commands (`08:00` / `08:30` / `09:00`); there is no
   `workspace-sessions:cleanup`. Presence state lives entirely in the socket layer, so a
   restart of the app does not need a reaper — the next `here()` reseeds the roster.
5. **`channelReady` gating is intentionally strict.** The header reads the roster only when
   `connectionStatus === 'connected'` **and** `channelReady` is true; while a subscription
   is pending or rejected the stack shows self alone. This looks like "presence is broken"
   when it is actually "presence is not yet proven".
6. **Broadcast events are not queued.** There are no `ShouldBroadcast` events left in
   `app/` at all — only client whispers (`cursor-moved`, `cursor-visibility`) and the
   presence channel's own join/leave notifications.

---

## 7. Troubleshooting map

| Symptom | Likely cause |
|---|---|
| Header shows only you, console says no `VITE_PUSHER_APP_KEY` | `.env` missing the `VITE_PUSHER_*` block (B2) or Vite not restarted after editing `.env` |
| `419` on `/broadcasting/auth` | Session expired or the `X-XSRF-TOKEN` header missing — `lib/echo.ts` reads it fresh via `headersProvider`, so check the cookie exists |
| `403` on the handshake | Role is not `engineer`/`super_admin`, or the cemetery id does not exist (`WorkspacePresence::authorize` denies both identically, on purpose) |
| `404` on the handshake | Same as above — `routes/channels.php` denial surfaces as 403/404 depending on the driver; unknown cemetery ids are the usual cause |
| Empty response / "unexpected response" on the handshake | `BROADCAST_CONNECTION=log` or `null` (B3) |
| Handshake 200 but no socket | Client still points at Pusher's hosted cluster while you are testing Reverb, or vice versa (B4) |
| Second user never appears | Both windows logged in as the same account (roster is keyed by **user id**), or one window is on a different `cemeteryId` |

---

## 8. Verification status of this document

```text
php artisan test        → 572 passed (3164 assertions), 0 failed
php artisan route:list  → realtime routes: broadcasting/auth, engineer, engineer/workspace
php artisan schedule:list → reminders:installment, reminders:renewal, reminders:contract-term
composer show laravel/reverb → NOT INSTALLED (blocker B1)
this file                → LF line endings (per .gitattributes: * text=auto eol=lf), 11753 bytes, 0 CR bytes
```
