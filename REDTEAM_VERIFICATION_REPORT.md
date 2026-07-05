# REDTEAM Verification Audit — Jigjiga Food Delivery

**Date:** 2026-07-05
**Audit branch:** `audit/redteam-verification-2026-07-05` (from `chore/chapa-payment-alignment`)
**Scope:** Full repository, verification-only. No fixes applied. No real payment, SMS, Firebase, Maps, customer, restaurant, or production services were contacted. The pre-existing Git stash (`Preserve local files before REDTEAM audit`) was not touched.
**Machine-readable findings:** [`security-audit/findings.json`](security-audit/findings.json)
**Reproduction tests:** [`security-audit/tests/`](security-audit/tests/) (run with `cd backend && npx jest --config ../security-audit/tests/jest.config.js`)

## How to read this report

Every finding below was independently re-derived from the current source on this branch (not assumed from any prior description), classified as one of:

- **CONFIRMED** — verified true against the current code, with file/line evidence and, where practical, a runnable reproduction test.
- **PARTIALLY CONFIRMED** — the underlying issue is real but narrower/different in scope than a naive read would suggest.
- **NOT CONFIRMED** — checked and found to be a non-issue (control is working as intended).
- **OBSOLETE / FIXED** — not applicable this pass (nothing in scope matched this).
- **UNABLE TO VERIFY** — could not be conclusively established without a live environment or missing information.

## Summary table

| ID | Finding | Category | Severity | Status |
|----|---------|----------|----------|--------|
| F1 | No DB-level exclusion on one-active-payment-intent rule | Payment-initiation concurrency | HIGH | CONFIRMED |
| F2 | Verification worker's "atomic claim" is a no-op | Payment-worker race conditions | HIGH | CONFIRMED |
| F3 | Restaurant notification has no idempotency guard | Notification idempotency | MEDIUM | CONFIRMED |
| F4 | Refund idempotency key scoped per-admin, not per-order | Duplicate refunds | HIGH | CONFIRMED |
| F5 | Refund retries not idempotent against Chapa | Refund retry safety | HIGH | CONFIRMED |
| F6 | No network timeout on any Chapa HTTP call | Chapa network timeouts | MEDIUM | CONFIRMED |
| F7 | No fail-fast guard against `PAYMENT_PROVIDER=mock` in prod | Mock-payment production fallback | MEDIUM | CONFIRMED (narrower than a full bypass — see below) |
| F8 | No JWT revocation mechanism | JWT revocation | HIGH | CONFIRMED |
| F9 | Admin JWT stored in `localStorage` | Admin token storage | MEDIUM | CONFIRMED (pre-flagged in CLAUDE.md, still open) |
| F10 | Feature-flag name mismatch blocks all payments after seed | Feature-flag mismatches | HIGH | CONFIRMED |
| F11 | Path params not validated as UUIDs | Input validation / seeded UUID validation | LOW | CONFIRMED |
| F12 | No explicit CORS allowlist | API contract / security headers | LOW | CONFIRMED (fails closed, not open) |
| F13 | GPS coordinates accepted with no range validation | GPS privacy / input validation | MEDIUM | CONFIRMED |
| F14 | No retention/purge policy for rider location history | GPS privacy | MEDIUM | CONFIRMED |
| F15 | Reconciliation sweep: no batch limit, no overlap guard | Reconciliation | LOW | CONFIRMED |
| F16 | Docker: root user, `npm install`, unguarded auto-migration | Docker configuration | MEDIUM | CONFIRMED |
| F17 | Secret hygiene | Secret hygiene | INFORMATIONAL | NOT CONFIRMED (verified clean) |
| F18 | CI/CD: no auto-deploy (good); dead client dart-defines | CI/CD | LOW | CONFIRMED |
| F19 | Mobile security: several controls verified clean | Mobile security | LOW | CONFIRMED (mostly positive; one inherited gap) |

**Severity distribution:** 6 HIGH, 6 MEDIUM, 5 LOW, 2 INFORMATIONAL.

---

## HIGH severity

### F1 — Payment-initiation concurrency: no DB-level exclusion on one-active-payment-intent rule

**File:** `backend/src/modules/payments/payment-intent.service.ts:42-136`, `backend/prisma/schema.prisma:239-269`

`initiatePayment()` does a check-then-act: it runs `paymentIntent.findFirst({ where: { orderId, status: { in: ['PENDING_PAYMENT','AWAITING_VERIFICATION'] } } })`, and only if nothing is found does it call the Chapa/mock provider and insert a new `PaymentIntent` inside a `$transaction`. There is **no DB-level uniqueness constraint** enforcing one active intent per order — `PaymentIntent` only has a non-unique `@@index([orderId, status])`. `idempotencyKey`/`merchantReference` are unique but freshly generated per call, so they can't dedupe two concurrent calls for the same order.

Two "concurrent" `initiatePayment` calls for the same order (double-tap, two tabs, retried client request) both read `findFirst` before either commits its transaction, both see no existing active intent, and both proceed — creating two Chapa checkout sessions and two `PaymentIntent` rows for one order.

**Reproduced:** `security-audit/tests/payment-initiation-race.spec.ts` — PASS (2 provider calls, 2 distinct intent IDs for one order, under genuinely concurrent calls with mocked Prisma/provider).

**Impact:** Duplicate checkout sessions; possible double-charge if a customer completes both. Violates CLAUDE.md §5 rule 6 ("One active payment intent is allowed per order") and rule 7 (idempotent payment initiation).

**Remediation:** Add a Postgres partial unique index on `orderId` scoped to the active-status set, or serialize the check+insert with `SELECT ... FOR UPDATE` / an advisory lock keyed on `orderId`.

---

### F2 — Payment-verification worker's "atomic claim" does not provide mutual exclusion

**File:** `backend/src/modules/payments/payment-verification.worker.ts:19-21, 82-92`

The file's own header comment claims: *"Concurrency: uses conditional update to claim intents atomically, preventing duplicate processing across multiple backend instances."* The actual claim step is:

```ts
const claimed = await this.prisma.paymentIntent.updateMany({
  where: { id: intentId, status: 'AWAITING_VERIFICATION' },
  data: { updatedAt: new Date() },
});
if (claimed.count === 0) return;
```

This update never changes `status` — it stays `AWAITING_VERIFICATION` after the "claim." A second concurrent `verify()` call for the *same* intent (an overlapping `@Interval(5000)` firing, or a second backend replica — which CLAUDE.md §8 explicitly requires the codebase to be safe for before horizontal scaling) will match the same `where` clause and also get `claimed.count === 1`. There is no real mutual exclusion between two in-flight `verify()` calls on the same intent.

**Reproduced:** `security-audit/tests/payment-verification-race.spec.ts` — PASS (two concurrent `verify()` calls both call `provider.getTransactionStatus` and both fire customer + restaurant notifications for one payment confirmation).

**Impact:** Duplicate restaurant SMS/WhatsApp and customer notifications for a single payment event (see F3); the codebase is not currently safe for >1 backend instance, contrary to what the code comment claims — an overclaim relative to CLAUDE.md §14 ("never label a feature complete when... provider behavior is unconfirmed").

**Remediation:** Make the claim actually exclusive — e.g. atomically transition to an intermediate `VERIFYING` status, or use a DB advisory lock / `SELECT FOR UPDATE` keyed on `intentId`.

---

### F4 — Refund idempotency key scoped per-admin, not per-order (duplicate refund via two admins)

**File:** `backend/src/modules/refunds/refund.service.ts:60-113`

`idempotencyKey = \`refund:${orderId}:${adminId}\`` is scoped to (orderId, adminId), not orderId alone. Two different admins refunding the same order each get a distinct key, each pass the idempotency check (no match, since keys differ), and each create a separate `Refund` row and call the provider for the full `intent.amount`.

**Reproduced:** `security-audit/tests/duplicate-refund-cross-admin.spec.ts` — PASS (admin-A and admin-B both successfully refund the same order; `provider.initiateRefund` called twice, two distinct refund IDs).

**Impact:** Real financial risk once Chapa Live Mode is active — the same payment can be refunded twice via two admin accounts. This violates CLAUDE.md §5 rule 7 and the §15 minimum protected scenario "duplicate refund is blocked," which as implemented only actually blocks an *exact repeat call by the same admin*, not a concurrent same-admin race or any cross-admin call.

**Remediation:** Derive `idempotencyKey` from `orderId`/`paymentIntentId` alone; add a DB constraint allowing at most one non-terminal-failed `Refund` per `paymentIntentId`; handle the unique-constraint violation gracefully instead of leaving it unhandled.

---

### F5 — Refund retries are not idempotent against Chapa

**Files:** `backend/src/modules/payments/providers/chapa/chapa.adapter.ts:98-137`, `backend/src/modules/refunds/refund.service.ts:119-161`

`RefundService` retries `provider.initiateRefund()` up to 3 times immediately (no backoff) on any thrown error. `ChapaAdapter.initiateRefund()` receives an `idempotencyKey` but never includes it in the request body sent to Chapa (`{ tx_ref, amount, reason }` only — confirmed by capturing the actual outgoing body). No idempotency header is sent either.

**Reproduced:** `security-audit/tests/chapa-retry-and-timeout.spec.ts` (first block) — PASS: the captured outgoing request body has exactly the keys `amount`, `reason`, `tx_ref` — no `idempotencyKey`.

**Impact:** If a refund call succeeds on Chapa's side but the local response is lost (timeout/connection reset — see F6), the retry resubmits an indistinguishable *new* refund request, risking a duplicate real-money refund at the gateway. `getRefundStatus()` is also unconfirmed and currently always returns `REFUND_UNKNOWN` (a documented CLAUDE.md §7 blocker), so there is no reliable way to detect this after the fact via polling.

**Remediation:** Forward the idempotency key to Chapa once/if their API supports it (confirm with Chapa support). Until then, do not blindly retry ambiguous failures (timeouts) — treat them as requiring manual reconciliation, not automatic retry.

---

### F8 — No JWT revocation mechanism

**Files:** `backend/src/modules/auth/jwt.strategy.ts:8-21`, `auth.module.ts`, `auth.controller.ts`

`JwtStrategy.validate()` only checks that `payload.sub`/`payload.role` are present — it never re-queries the database for `isActive`, current `role`, or a token version. There is no logout endpoint, no blacklist, and no token-version column anywhere in `modules/auth`. Default `JWT_EXPIRES_IN` is `7d`.

**Impact:** Suspending a user, changing their role, or a stolen token (see F9) cannot be invalidated before natural expiry — up to 7 days of continued access regardless of server-side state changes.

**Remediation:** Add a `tokenVersion`/`passwordChangedAt` column on `User`, embed it in the JWT payload, validate it per-request in `JwtStrategy`; add a logout endpoint that increments it.

---

### F10 — Feature-flag name mismatch: seeded `EBIRR_PAYMENT_ENABLED` vs. enforced `PAYMENT_ENABLED` — payments silently blocked

**Files:** `backend/prisma/seed.ts:32-45`, `backend/src/modules/feature-flags/feature-flags.service.ts:4-12,32-44,63-72`, `backend/src/modules/feature-flags/feature-flags.controller.ts:20-28`, `admin-portal/src/pages/FeatureFlagsPage.tsx`

`FLAGS.PAYMENT_ENABLED` resolves to the literal string `'PAYMENT_ENABLED'`, and that is exactly what `PaymentIntentService.initiatePayment()` checks (`flags.requireEnabled(FLAGS.PAYMENT_ENABLED)`). `backend/prisma/seed.ts` — the only flag-seeding code path that actually runs — seeds a row literally named `'EBIRR_PAYMENT_ENABLED'` (matching CLAUDE.md §11's mandated flag name verbatim). `FeatureFlagsService.seedRequiredFlags()`, the method that *would* create a `'PAYMENT_ENABLED'` row, is never called anywhere in the codebase (`grep -rn seedRequiredFlags backend/src backend/prisma` returns only its own definition).

**Reproduced:** `security-audit/tests/feature-flag-mismatch.spec.ts` — PASS: against a Prisma stub seeded exactly as `prisma/seed.ts` would produce (only `EBIRR_PAYMENT_ENABLED = true`), `requireEnabled(FLAGS.PAYMENT_ENABLED)` throws `ServiceUnavailableException`.

**Impact:** Immediately after any fresh seed/demo setup — including the seed script's own intended "all 5 flags enabled for demo" state — every payment-initiation call fails with a 503. The admin portal's Feature Flags page shows a togglable `EBIRR_PAYMENT_ENABLED` row that has **zero effect** on the real gate, and never shows `PAYMENT_ENABLED` at all unless an admin manually creates it via the API with that exact literal string.

**Remediation:** Pick one canonical flag name and use it consistently across `seed.ts`, `FLAGS`, and CLAUDE.md §11. Add a startup assertion that fails fast if any `FLAGS` entry has no corresponding DB row, so this class of drift can't silently ship again. Add `@IsIn` runtime validation to `PATCH /feature-flags/:flag`.

---

## MEDIUM severity

### F3 — Restaurant notification has no idempotency guard (compounds F2)

`notifyRestaurant()` (`backend/src/modules/notifications/restaurant-notification.service.ts:31-100`) always creates a new `RestaurantNotification` row and attempts a send — no check for an existing notification on the order. Low real-world impact today (SMS_PROVIDER defaults to stub), but combined with F2 it will send duplicate real notifications the moment a real SMS provider is configured.

### F6 — No network timeout on any Chapa HTTP call

`ChapaAdapter`'s `post()`/`get()` helpers (`backend/src/modules/payments/providers/chapa/chapa.adapter.ts:155-189`) call `fetch()` with no `AbortSignal`/timeout at all.

**Reproduced:** `security-audit/tests/chapa-retry-and-timeout.spec.ts` (second block) — PASS: a hung fetch mock never resolves within a 50ms race window, and the captured `fetch` call options have no `signal`.

A hung Chapa response hangs the customer's checkout request indefinitely, stalls per-cycle verification (compounding F2), and blocks admin refund requests indefinitely (compounding F5's timeout-vs-failure ambiguity). **Remediation:** add `AbortSignal.timeout(...)` to all three Chapa calls.

### F7 — No fail-fast guard against `PAYMENT_PROVIDER=mock` in production; unauthenticated mock-pay routes always mounted

**PARTIALLY CONFIRMED — narrower than it first appears.** `createPaymentProvider()` (`backend/src/modules/payments/payments.module.ts:20-36`) has no `NODE_ENV`/production guard analogous to `ChapaConfig`'s explicit `CHAPA_MODE==='live'` block. `MockPayController` is unconditionally registered and is documented as intentionally unauthenticated.

I verified this is **not** a live financial bypass when `PAYMENT_PROVIDER=chapa`: `MockPayController` depends on `MockPaymentAdapter` directly (not the `PaymentProviderPort` DI token), so its in-memory store is completely disconnected from the real `ChapaAdapter`/`PaymentIntentService`/`PaymentVerificationWorker` used in Chapa mode. Hitting its routes in Chapa mode only mutates an inert, unused object. The real exposure is narrower: (a) no fail-fast if `PAYMENT_PROVIDER` is ever misconfigured to `mock` outside dev, and (b) the unauthenticated demo routes are reachable in every environment, which is unnecessary attack surface even though it isn't currently exploitable for financial gain. **Remediation:** add a `NODE_ENV==='production' && PAYMENT_PROVIDER==='mock'` fail-fast check; gate `MockPayController` registration on the active provider.

### F9 — Admin JWT stored in `localStorage`

`admin-portal/src/pages/LoginPage.tsx:23` / `services/api.ts:12-21` store and read the admin JWT via `localStorage`, which is readable by any same-origin JS (single XSS = token theft). **This exact gap is already named in CLAUDE.md §10** as a pre-pilot review item — this audit confirms it is still open. Combined with F8 (no revocation), a stolen token grants up to 7 days of admin access. **Remediation:** move to an HttpOnly/Secure/SameSite cookie, or at minimum pair with F8's fix and a much shorter admin token lifetime.

### F13 — GPS coordinates accepted with no range validation

`GpsController.updateLocation` (`backend/src/modules/gps/gps.controller.ts:14-25`) extracts `lat`/`lng`/`accuracy` via bare `@Body('lat')` property extraction rather than a class-validator DTO, so the global `ValidationPipe` never runs against these fields — no `@IsLatitude()`/range checks exist anywhere before the values are persisted and surfaced on the live tracking map. **Remediation:** introduce a validated `UpdateLocationDto`.

### F14 — No retention/purge policy for rider location history

No scheduled job, TTL, or manual cleanup exists anywhere for the `RiderLocation` table (`grep -rniE "retention|purge|cleanup" backend/src` → no matches) — every delivery accumulates unbounded location history, contrary to CLAUDE.md §11's explicit requirement. **Remediation:** add a scheduled purge job mirroring the existing `ReconciliationScheduler` pattern.

### F16 — Docker: backend runs as root; `npm install` instead of `npm ci`; migrations auto-apply with no backup gate

`backend/Dockerfile` has no `USER` directive (runs as root) and uses `npm install` (vs. `admin-portal/Dockerfile`'s correct `npm ci`). `docker-entrypoint.sh:5` runs `npx prisma migrate deploy` unconditionally on every container start in every environment, with no backup step or approval gate — none of CLAUDE.md §11's migration-safety checklist is enforced in the actual deploy path. **Remediation:** add `USER node`; switch to `npm ci`; move migrations to a separately-gated deploy step.

---

## LOW severity

### F11 — Path parameters not validated as UUIDs

No `ParseUUIDPipe` is used anywhere in the backend; bare `@Param()` args (e.g. `RestaurantsController`'s `:id`/`:restaurantId`/`:categoryId`) reach Prisma unvalidated. Positive control verified: `CreateOrderDto.restaurantId` **is** properly validated with `@IsUUID()` since it's a body DTO field — the gap is specific to path params. Not an information-disclosure risk in practice (Nest's default exception handling suppresses stack traces in production), but malformed IDs surface as generic 500s instead of clean 400s. **Remediation:** add `ParseUUIDPipe` for all ID path params.

### F12 — No explicit CORS allowlist

`app.enableCors(...)` is never called in `main.ts`. This defaults to CORS disabled (fails closed — safe), not an explicit reviewed allowlist as CLAUDE.md §10 calls for. Not currently exploitable given the admin portal's same-origin nginx proxy topology, but it's an implicit side effect of omission rather than a reviewed decision. **Remediation:** add an explicit `enableCors({ origin: [...] })`.

### F15 — Reconciliation sweep: no batch limit, no run-overlap guard

Core late-confirmation logic (`backend/src/modules/reconciliation/reconciliation.scheduler.ts`) is correct. `sweep()`'s query has no batch/pagination limit, and nothing prevents an admin-triggered `POST /reconciliation/run` from overlapping a concurrently firing scheduled sweep — `handleLateConfirmed()` has no status-guarded `updateMany` the way the payment-verification worker's `expire()` does. **Remediation:** add pagination and a conditional-update guard.

### F18 — CI/CD: no auto-deploy to production (good); dead client dart-defines

No workflow in `.github/workflows/` deploys anywhere — consistent with CLAUDE.md's "staging and deployment" still being an open blocker requiring separate approval. The Chapa sandbox workflow is manual-trigger-only and mocks all HTTP, correctly. However, `ci.yml` passes `--dart-define=APP_ENV=demo --dart-define=ALLOW_MOCK_PAYMENT=true` to the customer-app release build, but neither define is referenced anywhere in the Dart source — dead configuration implying a client-side control that doesn't actually exist. Not a vulnerability (the real gate is server-side, F7), but should be cleaned up or wired to an actual purpose.

### F19 — Mobile security: several controls verified clean

Both `customer-app` and `rider-app` correctly use `flutter_secure_storage` (Keystore-backed) for the JWT — materially better than the admin portal's `localStorage` (F9). Checkout correctly uses Android Custom Tabs and never trusts the redirect/app-resume signal for payment confirmation (matches CLAUDE.md §6). No custom deep-link scheme is registered, so there's no deep-link-hijacking surface for payment confirmation. The only gap is inherited from F8: `AuthService.logout()` only clears local storage, so a token copied off-device before logout remains valid server-side regardless. Certificate pinning is not implemented — **UNABLE TO VERIFY as a required gap** since CLAUDE.md does not mandate it at this phase; noted for a future hardening pass.

---

## INFORMATIONAL

### F17 — Secret hygiene: verified clean (NOT CONFIRMED as a problem)

`.gitignore` (root, `backend/`, `admin-portal/`) correctly excludes all real `.env` variants; `git ls-files` confirms none are tracked; a repo-wide grep for Chapa/Google-API-key/PEM-key patterns found only an obviously-fake placeholder inside a Jest test fixture. CI workflows reference secrets only via `${{ secrets.* }}` and never print them. No action needed.

---

## Build / lint / test verification (all run locally, no network, no real services)

| Check | Result |
|---|---|
| Backend `npm run lint` | **FAIL** — 2 pre-existing `@typescript-eslint/require-await` errors in `payment-verification.worker.spec.ts:29` and `reconciliation.scheduler.spec.ts:20` (unrelated to this audit's findings; not fixed, per verification-only scope) |
| Backend `npm test -- --forceExit` | **PASS** — 13 suites, 113 tests, 0 failures |
| Backend `npm run build` | **PASS** |
| `npx prisma validate` | **PASS** (placeholder `DATABASE_URL`, no real DB connection) |
| `customer-app` `flutter analyze` | **PASS** — 3 informational deprecation notices only |
| `customer-app` `flutter test` | **PASS** — 6 tests, 1 suite |
| Audit reproduction tests (`security-audit/tests/`) | **PASS** — 5 suites / 6 tests, reproducing F1, F2, F4, F5, F6, F10 against fully mocked Prisma/provider/fetch |

No real Chapa, SMS, Firebase, Maps, or production database/service was contacted at any point during this audit.

## What was not changed

This was a verification-only pass. No production code was modified. The only new files are this report, `security-audit/findings.json`, and the reproduction tests under `security-audit/tests/`. The pre-existing stash `Preserve local files before REDTEAM audit` was left untouched.

## Recommended next steps (priority order)

1. Fix F10 (feature-flag mismatch) — trivial, one-line-scope fix, currently breaks all payments after any fresh seed.
2. Fix F1, F2, F4, F5 (concurrency/idempotency around money movement) — these are the highest-impact gaps given CLAUDE.md's non-negotiable payment/refund rules.
3. Add F6's Chapa timeouts (cheap, unblocks safer retry semantics for F5).
4. Address F8/F9 together (token revocation + admin storage) before any pilot handling real admin credentials.
5. Everything else (F3, F7, F11-F16, F18-F19) can follow as hardening work; none block correctness of the happy path today.
