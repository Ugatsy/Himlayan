# Session Status — realtime/collaboration rework (2026-10-10)

> **Purpose:** a resumable snapshot of this working tree for the next session — what was
> done, what is still uncommitted, what was deliberately left behind, and what still has
> to be verified. Delete or fold this file into the commit notes once the work is committed.
>
> Nothing in this tree has been staged, committed or pushed. All work below is **uncommitted**.

---

## 1. Environment facts (they differ from AGENTS.md)

| Thing | Value on this machine |
|---|---|
| Platform | **win32 / PowerShell 5.1** — no `head`, no `&&`, `Select-String` is case-insensitive |
| PHP | `php` on PATH → `C:\Projects\php-8.5.1\php.exe` (PHP **8.5.1**, ZTS, has `pdo_sqlite` + `pdo_pgsql`) |
| AGENTS.md's `/usr/bin/php` | **does not exist here** (that path is from the Linux container). Use `php artisan test` |
| Test DB | `phpunit.xml` → SQLite `:memory:`, so no Docker DB needed for tests |
| `git diff` warning | `.gitattributes` = `* text=auto eol=lf`; never write CRLF into repo files or `git status` shows phantom `M` |
| npm validation | `npm run typecheck` / `npm run lint` are **forbidden by the standing task constraint** — they have *not* been run since the realtime files were written |

---

## 2. Repo state

```
branch          system-upgrade   (no upstream; master...HEAD = 0 ahead / 0 behind)
HEAD            d276004  Refactor map components and improve gate icon consistency  (2026-10-08)
stash           (none)
working tree    27 tracked files changed, 12 untracked files — see §5
last test run   php artisan test → 572 passed (3164 assertions), 0 failed, 200.05s
```

Test-count history for context: **536** (AGENTS.md baseline, stale) → **583** (after the
realtime stack + first task) → **572** (current, after the second task removed 11 session
tests and added 1).

---

## 3. Constraints in force for this line of work

1. **Do not run npm validation commands** (`npm run typecheck`, `npm run lint`, `npm run build`).
2. **Do not touch Public / Admin / Cemetery Admin pages or the map.**
3. **Do not commit / stage / push** unless explicitly asked.
4. Run `php artisan test` and report the result at the end of every task.
5. The **cemetery invitation removal** was already done in a previous session — do not redo it.
6. The **staff/user invite system** (`UserInvite*`, `UserInviteController`, `UserInviteMail`,
   `InviteLink`, `config/invite.php`, `routes/auth.php invite.store`, `invite.show`,
   `Auth/SetPasswordFromInvite`, `Auth/InviteInvalid`, all `Components/Admin/Users/*` invite UI)
   is a **different feature and must stay**.

---

## 4. Work completed

### 4.1 Task A — cemetery invitation system removed (previous session, done)

**Deleted**
- `app/Http/Controllers/Api/InviteController.php`
- `app/Models/CemeteryCollaborator.php`
- `resources/js/Pages/Engineer/InviteAcceptPage.tsx`

**Added**
- `database/migrations/2026_10_10_000001_drop_cemetery_collaborators_table.php`
  (`up()` = `dropIfExists`, `down()` = recreate; the create migration
  `2026_10_01_000011_create_cemetery_collaborators_table.php` was **kept untouched**)

**Modified** — `Navbar.tsx` (presence-only avatar stack + `+N` chip, all invite UI/heartbeat
removed), `CollaboratorPanel.tsx`, `CollaboratorAvatar.tsx` (docblock only),
`EngineerCollaborationProvider.tsx`, `useEngineerCollaboration.ts` (comments),
`app/Services/WorkspacePresence.php`, `routes/web.php`, `tests/Feature/WorkspacePresenceTest.php`,
`tests/Feature/UserInviteFlowTest.php`, plus docs: `ENGINEER_WORKSPACE.md`,
`docs/system-context.md`, `docs/dashboard-audit-and-specification.md`,
`docs/CLEANUP_AUDIT.md`, `ACCOUNT_SECURITY_AUDIT.md`, `DEPLOYMENT_READINESS.md`,
`docs/engineer-realtime-collaboration-audit.md`.

**Deliberately left behind:** the staff invite system (§3.6), the create migration,
the `cemetery_maps.public` cache const (it lived duplicated in `InviteController`, so
removing the controller needed no move), and the unused `cemeteryId` prop still passed to
`Navbar` (`noUnusedLocals` is `false`).

### 4.2 Task B — server-side workspace session system removed (current session, done)

**Principle now in force:** *who is online* comes only from the Pusher presence channel.
Laravel's only realtime job is signing `POST /broadcasting/auth`. No `workspace_sessions`
table, no session HTTP endpoints, no server-published events, no keepalive, no cron, no queue.

**Deleted (7 files + 1 empty dir)**
- `app/Http/Controllers/Api/WorkspaceSessionController.php`
- `app/Models/WorkspaceSession.php`
- `app/Events/WorkspaceSessionJoined.php`, `…Updated.php`, `…Left.php`
  (the `app/Events/` directory itself — it held nothing else)
- `app/Http/Middleware/EnsureWorkspaceAccess.php`
- `app/Console/Commands/CleanupWorkspaceSessions.php`
- `database/migrations/2026_10_01_000039_create_workspace_sessions_table.php`
  — **create migration deleted outright, no drop migration added** (never deployed)

**Rewritten**
| File | What changed |
|---|---|
| `resources/js/hooks/useEngineerCollaboration.ts` | 836 → 510 lines. Removed: `postSession`, the `enqueue` queue, `joinSession`/`keepalive`/`leaveSession`, the 30s keepalive timer, the `pagehide` leave fetch, the `visibilitychange` keepalive, `prune()`, `SESSION_TTL_MS`, `CURSOR_TTL_MS`, `applySessionEvent`, `forgetSession`, the three `.workspace.session.*` listeners, the `rejoin`/`keepalive` retry tasks, the local `readXsrfToken`, the `jsonRequest` import. Kept: Echo singleton, connection-status mapping, open/closeChannel driven by status, `here`/`joining`/`leaving`, `channel.error` + the `reopen` ladder (5s/15s/30s, max 3, retry on 403/404/5xx/null), `channelReady`, `subscriptionError` (channel/Echo only), cursor store + whisper helpers, `sessionKey`. `here()` reseed now also drops cursors of users no longer in the roster |
| `resources/js/types/realtime.ts` | `Collaborator = { user: RealtimeUser; lastSeenAt: number }`; deleted `CollaboratorSession`, `SessionViewport`, `SessionPayload`, `SessionEventPayload`, `SessionLeftPayload`; cursor types + `ConnectionStatus` + `PresenceInfo` + whisper shapes kept |

**Edited**
- `resources/js/Components/Engineer/EngineerCollaborationProvider.tsx` — docblock: `subscriptionError` is channel-only
- `resources/js/Components/Engineer/Navbar.tsx` — 1 comment line
- `resources/js/Pages/Engineer/EngineerWorkspacePage.tsx` — comment (no join POST)
- `routes/web.php` — 3 routes + `WorkspaceSessionController` import removed; replacement comment
  says presence has no HTTP surface
- `routes/channels.php` — header comment: this handshake is the whole realtime surface
- `bootstrap/app.php` — `'workspace'` alias removed (the `shouldRenderJsonWhen` change stays)
- `app/Providers/AppServiceProvider.php` — `RateLimiter::for('workspace-sessions')` block removed
  → file is now **content-identical to HEAD**
- `routes/console.php` — `workspace-sessions:cleanup` schedule removed → **content-identical to HEAD**
- `app/Services/WorkspacePresence.php` — removed `channel()` + the `PresenceChannel` import;
  kept `authorize`, `canAccess`, `cemeteryExists`, `presenceInfoFor`, `avatarUrl`, `DEFAULT_CEMETERY_ID`
- `tests/Feature/WorkspacePresenceTest.php` — 19 → 8 tests (see §4.3)
- `.env.hostinger.example` — broadcasting comment no longer mentions workspace-session join

**Docs**
- `ENGINEER_WORKSPACE.md` §21 Collaborator Presence — states presence needs **no database
  table, no cron and no queue**
- `docs/system-context.md` — new §6.3 bullet "No server-side realtime state", Scheduling row
  now says "reminder commands only"
- `docs/engineer-realtime-collaboration-audit.md` — banner extended: the proposed
  `workspace_sessions` option was built and then removed; migration deleted, not dropped

**Verified after the change**
```
php artisan route:list  → only broadcasting/auth + the engineer/workspace page route
php artisan schedule:list → only the 3 reminder commands (08:00 / 08:30 / 09:00)
repo-wide grep           → zero PHP/TS references to WorkspaceSession, EnsureWorkspaceAccess,
                           CleanupWorkspaceSessions, workspace-sessions, workspace.session.*
php -l                   → clean on every edited PHP file
php artisan test         → 572 passed (3164 assertions), 0 failed
```

### 4.3 Test file `tests/Feature/WorkspacePresenceTest.php` (8 tests now)

Kept: engineer allowed, **super_admin allowed (new)**, cemetery_admin denied, unknown cemetery denied,
unauthenticated rejected, default-himlayan allowed, presence payload never leaks email/role,
profile colour stable. Deleted: the 8 session-lifecycle tests, 3 broadcast-failure tests,
the cleanup test, and both helpers (`makeBroadcastingThrowAndCaptureReported`,
`realEventDispatcher`, the class-level `Event::fake`).

---

## 5. Full working-tree inventory (all uncommitted)

### Tracked — modified
| File | Which task | Note |
|---|---|---|
| `.env.example` | **prior session** | broadcasting/Echo block (BROADCAST_CONNECTION=log, VITE_PUSHER_*) |
| `.env.hostinger.example` | prior + B | broadcasting block; B removed the workspace-session wording |
| `.github/workflows/deploy.yml` | **prior session** | +7 lines (not inspected this session) |
| `ACCOUNT_SECURITY_AUDIT.md` | A | invite line struck, precedent reference rewritten |
| `DEPLOYMENT_READINESS.md` | A | dropped `/api/invites*` from the API list |
| `ENGINEER_WORKSPACE.md` | A + B | header table, §21 Collaborator Presence |
| `bootstrap/app.php` | **prior + B** | prior: `shouldRenderJsonWhen`; B: `-workspace` alias |
| `composer.json` / `composer.lock` | **prior session** | pusher package |
| `docs/CLEANUP_AUDIT.md` | A | two migration rows marked dropped |
| `docs/dashboard-audit-and-specification.md` | A | H.2.3/H.2.4 banners, KPI row, table row |
| `docs/system-context.md` | A + B | §6.3 presence, §6.4 invitations, scheduling row, route/model rows |
| `package.json` / `package-lock.json` | **prior session** | lint script grew to cover the collaboration files |
| `resources/js/Components/AccountMenu.tsx` | **prior session** | exports `resolveAvatarUrl` |
| `Components/Admin/Users/AddUserModal.tsx`, `userForm.ts`, `Admin/ui/Feedback.tsx` | **prior session** | untouched by A/B (Admin surface — out of scope) |
| `Components/Engineer/Navbar.tsx` | A + B | presence-only header; B changed 1 comment |
| `Pages/Engineer/EngineerWorkspacePage.tsx` | **prior + A/B comments** | provider wiring was already there |
| `resources/js/types/inertia.d.ts` | **prior session** | `has_pending_invite` (staff invites) |
| `routes/web.php` | A + B | invite routes then workspace-session routes removed |
| `tests/Feature/UserInviteFlowTest.php` | A | collaborator redirect test removed |
| `app/Models/User.php` | **prior session** | `profile_color` + PROFILE_COLORS |
| `app/Providers/AppServiceProvider.php` | B | **content-identical to HEAD now** (see §7) |

### Tracked — deleted
`app/Http/Controllers/Api/InviteController.php`, `app/Models/CemeteryCollaborator.php`,
`resources/js/Pages/Engineer/InviteAcceptPage.tsx` (task A)

### Untracked (new files, none of them committed yet)
| File | Origin |
|---|---|
| `app/Services/WorkspacePresence.php` | prior (edited by A and B) |
| `config/broadcasting.php` | prior — **keep** |
| `database/migrations/2026_10_10_000001_drop_cemetery_collaborators_table.php` | A |
| `docs/engineer-realtime-collaboration-audit.md` | prior (banner edited by A and B) |
| `resources/js/Components/Engineer/CollaboratorAvatar.tsx` | prior (A: docblock) |
| `resources/js/Components/Engineer/CollaboratorPanel.tsx` | prior (A: copy) |
| `resources/js/Components/Engineer/EngineerCollaborationProvider.tsx` | prior (A + B docblocks) |
| `resources/js/hooks/useEngineerCollaboration.ts` | prior (**rewritten by B**) |
| `resources/js/lib/echo.ts` | prior — untouched by B |
| `resources/js/types/realtime.ts` | prior (**rewritten by B**) |
| `routes/channels.php` | prior (B: header comment) |
| `tests/Feature/WorkspacePresenceTest.php` | prior (**rewritten by B**) |

> These 12 untracked files are the whole realtime feature. If they are not staged, none of
> this work survives a clean checkout — `git clean -fdx` would destroy it.

---

## 6. Open items / judgment calls to review

1. **Own-whisper guard added (B).** Spec said `sessionKey` is used to "ignore own whispers";
   that check did not exist, so `if (key === sessionKey) return;` was added to both whisper
   handlers in `useEngineerCollaboration.ts`. Harmless (there is still no cursor consumer)
   but it is new behavior — confirm or drop.
2. **New test added (B):** `test_super_admin_may_authorize_the_presence_channel` — the task
   listed super_admin as a kept case but no such test existed.
3. **Forward reference in `useEngineerCollaboration.ts`:** `scheduleRetry()` closes over
   `openChannel`/`closeChannel` declared later (the pair is mutually recursive). Valid
   JS/TS, but `tsc` has **not** been run to prove it. Note: `no-use-before-define` is *not*
   in `eslint.config.js`'s rule set, so lint should not flag it either.
4. **`docs/engineer-realtime-collaboration-audit.md` §11 ("Proposed additive changes")
   still *proposes* a `workspace_sessions` table** — only the top banner was extended.
   Rewrite the body if the doc must stop recommending it.
5. **No throttle on `/broadcasting/auth`** — unchanged from before this work (the only
   limiter that existed was on the session endpoints, now gone).
6. **Cursor idle-hiding now has no owner** — `CURSOR_TTL`/`prune` were removed per spec and
   `useEngineerCursors` still has no consumer, so nothing reads `SessionCursor.updatedAt`.
7. **Stale `AGENTS.md`:** it still says "currently 536 tests pass", lists no realtime files
   in its lint guidance, and its `/usr/bin/php` note does not apply on this Windows host.
8. **`eslint.config.js` `files:` array only lists the 2 big pages** while the lint *script*
   lists ~25 files — pre-existing mismatch; AGENTS.md says keep the two in sync.

---

## 7. Housekeeping notes

- `app/Providers/AppServiceProvider.php` and `routes/console.php` were edited to remove the
  B-task blocks and now match HEAD byte-for-byte. `AppServiceProvider` briefly picked up CRLF
  endings from a PowerShell write; that was converted back to LF (`.gitattributes` demands it),
  otherwise `git status` reports a phantom modification.
- Do **not** run `git add --renormalize .` casually — it would stage everything.
- `app/Events/` no longer exists. If a future feature needs broadcast events, recreate the dir.

---

## 8. Resume checklist

```bash
# 1. Confirm the suite is still green (Windows: plain `php`)
php artisan test                     # expect 572 passed

# 2. The two gates that were forbidden during the task — run before any commit
npm run typecheck                    # tsc --noEmit, strict, no `any`
npm run lint                         # --max-warnings 0; now covers
                                     #   hooks/useEngineerCollaboration.ts,
                                     #   types/realtime.ts, lib/echo.ts,
                                     #   EngineerCollaborationProvider.tsx,
                                     #   CollaboratorAvatar.tsx, CollaboratorPanel.tsx
npm run build

# 3. Optional: Docker end-to-end (AGENTS.md dev loop)
docker compose build web && docker compose up -d web
curl -s -o /dev/null -w "%{http_code}" http://localhost:8090/up   # expect 200

# 4. Review the open items in §6, then stage deliberately (12 untracked files matter)
git status --short
```

Suggested commit split once allowed:
1. `feat: realtime presence channel for the engineer workspace` (all 12 untracked files +
   `Navbar`, `EngineerWorkspacePage`, `echo`-related `.env.example`/`package.json`/`composer.*`)
2. `feat: remove the cemetery invitation system` (task A deletions + drop migration + docs)
3. `refactor: drop the server-side workspace session system` (task B)
4. `chore: unrelated pre-existing working-tree changes` (Admin/Users UI, deploy.yml — **not
   reviewed by this session**)

---

*Generated 2026-10-10 from the live working tree. Delete this file when its contents have
been committed or superseded.*
