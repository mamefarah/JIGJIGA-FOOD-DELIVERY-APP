# CLAUDE.md

## 1. Project Identity

This repository is the primary development baseline for **Jigjiga Food Delivery**.

Authoritative requirements:

1. `docs/PRD-v2.1.md` — base specification;
2. `docs/PRD-v2.2.md` — Pilot Readiness amendment;
3. this file — engineering execution rules.

Read all three before proposing architecture, changing code, creating migrations, or planning work.

If code and documentation conflict, stop and report the conflict before changing behavior.

## 2. Current Phase

Current phase: **Pilot Readiness**.

The system supports an internal end-to-end demonstration using mock integrations. It is not pilot-ready or production-ready.

Current external blockers include:

- Chapa Live Mode credentials and production-equivalent end-to-end verification (eBirr is processed via the confirmed Chapa aggregator; see §7);
- confirmation of the Chapa refund-status endpoint for Test Mode;
- real WhatsApp/SMS restaurant notification provider;
- Firebase credentials and delivery testing;
- Google Maps configuration;
- staging and deployment;
- integration and end-to-end tests;
- Google Play internal and closed testing;
- operational pilot procedures.

Do not repeat an initial repository gap analysis unless the user asks for one. Inspect the current state and continue from the approved baseline.

## 3. Architecture Direction

Use this repository as the development baseline.

The second ZIP-based Jigjiga Express repository may be used only as a reviewed UI or asset donor. Do not import:

- Cash on Delivery;
- secondary payment rails;
- mock-only architecture;
- ZIP-based source management;
- single-app multi-role production architecture.

Future integration with an existing Jigjiga Moto Deliver platform must be documented through an Architecture Decision Record. Do not claim reuse until the relevant code and contracts have been inspected.

Never break existing parcel-delivery behavior.

## 4. Primary Goal

Build a secure, auditable, financially sustainable, and operationally reliable food-delivery service for Jigjiga using:

- NestJS and TypeScript;
- PostgreSQL and Prisma;
- Flutter customer and rider apps;
- React and Vite admin portal;
- eBirr online pre-payment only;
- GPS tracking;
- FCM notifications;
- Google Play internal and closed testing.

## 5. Non-Negotiable Business Rules

1. No verified eBirr payment means no confirmed order.
2. Cash on Delivery is prohibited.
3. No second payment rail is allowed in MVP.
4. Riders never collect cash.
5. Restaurants must not prepare unpaid or unverified orders.
6. One active payment intent is allowed per order.
7. Payment initiation and refunds must be idempotent.
8. Customers may access only their own resources.
9. Riders may access only explicitly assigned resources.
10. Refunds require authorized admin roles and immutable audit history.
11. Related payment and order transitions must remain transactionally consistent.
12. Existing parcel-delivery functionality must not be broken.

## 6. Payment Rules

Required payment flow:

```text
PENDING_PAYMENT
  -> AWAITING_VERIFICATION
  -> PAID / PAYMENT_FAILED / EXPIRED / UNKNOWN
```

Late-confirmation flow:

```text
LATE_CONFIRMED
  -> REFUND_REQUIRED
  -> REFUND_PENDING
  -> REFUNDED / REFUND_FAILED
```

The NestJS backend is the source of truth. Never infer payment success from:

- the mobile redirect;
- the browser closing;
- app resume;
- a client-supplied status;
- a hidden or visible UI state.

The app may refresh status on resume, but only the backend may confirm payment.

## 7. Payment Gateway Guardrails (Chapa / eBirr Aggregation)

Chapa is the approved payment gateway aggregator used to process eBirr transactions (see `docs/PRD-v2.2.md` §3.1). The `PaymentProviderPort` abstraction with `ChapaAdapter` (Test Mode) and `MockPaymentAdapter` is the implemented payment baseline. The direct `EbirrProviderPort` / `MockEbirrAdapter` interface has been retired — do not reintroduce a parallel direct-eBirr integration without a new PRD amendment.

The following Chapa contract details are confirmed and implemented (`backend/src/modules/payments/providers/chapa/`):

- authentication via `Authorization: Bearer <CHASECK_TEST_...>` secret key;
- payment initiation via `POST /transaction/initialize`, returning `checkout_url`;
- transaction-status verification via `GET /transaction/verify/{tx_ref}`;
- refund/reversal initiation via `POST /refund`;
- webhook support via `POST /payments/chapa/webhook` with `x-chapa-signature` HMAC-SHA256, deduplicated and always re-verified against the transaction-status endpoint before changing state.

The following remain provisional until confirmed in writing (via Chapa merchant support or official docs):

- the Chapa refund-status endpoint behavior in Test Mode (currently returns `REFUND_UNKNOWN`);
- refund eligibility window, settlement timing, and retry rules for eBirr transactions routed through Chapa;
- Chapa Live Mode production onboarding.

`CHAPA_MODE=live` is blocked at the code level (`chapa.config.ts`) and must remain blocked until a separate production safeguard and explicit approval are in place. Keep the `mock` payment provider available for local development and testing.

Never expose Chapa secrets (`CHAPA_SECRET_KEY`, `CHAPA_WEBHOOK_SECRET`) to Flutter or the admin browser.

Never label the eBirr-via-Chapa integration complete while it uses `CHAPA_MODE=test` without real credentials, lacks end-to-end verification, or has not passed provider-backed tests. Test Mode with real credentials is Implemented; it is not Integrated or Pilot-ready until Live Mode is approved and the open items above are confirmed.

## 8. Reliability Controls

Implement and preserve:

- escalating payment-verification worker;
- scheduled reconciliation during pilot hours;
- nightly reconciliation at 11:59 PM;
- late-confirmed refund queue;
- one-active-payment-intent constraint;
- idempotency keys;
- transactional state transitions;
- retry limits and backoff;
- eBirr outage kill switch;
- safe feature-flag failure messages;
- batch limits and distributed-worker safety before horizontal scaling;
- monitoring and alerting before pilot.

## 9. Restaurant Operations

Every `PAID + CONFIRMED` order must trigger a restaurant notification attempt.

Required path:

```text
CONFIRMED
  -> RESTAURANT_NOTIFIED
  -> RESTAURANT_PREPARING
  -> READY_FOR_PICKUP
```

Failure path:

```text
REJECTED_BY_RESTAURANT
  -> REFUND_REQUIRED
```

The MVP is admin-mediated:

- record WhatsApp/SMS result;
- use admin phone confirmation when no acknowledgment is received;
- let an authorized admin record preparation, readiness, or rejection;
- move paid rejected orders into refund handling.

Do not label restaurant notification integrated while provider methods are stubs.

## 10. Security Requirements

Every sensitive route must enforce:

- authentication;
- role;
- ownership or assignment;
- current state transition;
- DTO validation;
- idempotency where required;
- audit event.

Also require:

- startup validation of critical environment variables;
- explicit token expiry policy;
- rate limiting on login, registration, payment, refund, and reconciliation routes;
- strict CORS allowlist;
- Helmet or equivalent security headers;
- no secrets in Git;
- redaction of passwords, tokens, provider secrets, and sensitive payloads;
- masked phone numbers in routine logs;
- dependency and vulnerability scanning.

Never rely on hidden UI controls for authorization.

Review admin token storage before pilot. Prefer secure HTTP-only cookies where the deployment design supports them.

## 11. Data and Migration Safety

Use, where practical:

- isolated food-delivery schema or clearly isolated tables;
- staging before production;
- backups before migrations;
- reversible migrations;
- feature flags;
- retention rules for rider locations and sensitive provider payloads.

For database changes:

1. create a reproducible Prisma migration;
2. review generated SQL;
3. test against a clean database;
4. test against representative populated data when relevant;
5. document rollback;
6. verify backup and restore;
7. never run destructive production migration without explicit approval.

Required feature flags:

```text
FOOD_DELIVERY_ENABLED
EBIRR_PAYMENT_ENABLED
GPS_TRACKING_ENABLED
REFUND_FLOW_ENABLED
RESTAURANT_NOTIFICATION_ENABLED
```

## 12. Refund Controls

Refund operations must:

- validate eligibility;
- require a reason;
- be idempotent;
- guard missing provider references;
- record provider request and response safely;
- record admin operator ID;
- notify the customer on success or failure;
- create immutable audit history.

Flag suspicious cases, including:

- more than three refunds by one admin per day;
- repeated rider, restaurant, or customer patterns;
- refund after `PICKED_UP`;
- refund after `ON_THE_WAY`;
- amount above the configured threshold.

## 13. Unit Economics

Store per delivered order:

- delivery fee;
- restaurant commission;
- rider pay;
- platform/service fee;
- eBirr transaction cost;
- map/API allocation;
- refund-cost allocation;
- support/admin allocation;
- contribution margin.

Pilot target: at least 70% of delivered orders must have positive contribution margin.

Commercial values must be configurable and versioned. Do not hard-code provisional rates as permanent source constants. Preserve the rates applied to each historical order.

## 14. Completion Labels

Use these meanings:

- **Implemented:** code exists and required automated checks pass.
- **Integrated:** the real external service or approved sandbox is connected and verified.
- **Pilot-ready:** security, monitoring, procedures, rollback, and end-to-end tests pass.
- **Production-ready:** production gate requirements pass.

Never call a feature complete when:

- it uses a mock or stub;
- credentials are missing;
- provider behavior is unconfirmed;
- UI is not connected to the backend;
- tests or builds were not run;
- required migrations are absent;
- operational fallback is undocumented or untested.

## 15. Testing Gates

Every behavior change requires appropriate tests.

Backend payment, order, refund, auth, authorization, reconciliation, restaurant workflow, and migration changes require unit tests and integration or end-to-end tests where practical.

Flutter changes require unit or widget tests. Critical checkout, app-resume verification, order tracking, GPS lifecycle, role restrictions, and terminal polling must be covered before pilot.

Admin operational and security-sensitive changes require component or end-to-end tests.

Minimum protected scenarios include:

- cross-customer access denied;
- rider access to unassigned orders denied;
- unauthorized refund denied;
- menu items belong to the selected restaurant;
- duplicate payment initiation is safe;
- duplicate refund is blocked;
- feature flags fail safely;
- no COD or non-eBirr path exists;
- late confirmation enters refund handling;
- restaurant rejection enters refund handling;
- refund result notifies customer.

A PR cannot be called complete if required tests are only described but not run.

## 16. Git and Pull Request Rules

- Never work directly on `main` for implementation work.
- Use one dedicated branch per approved work package.
- Keep pull requests focused and reviewable.
- Do not merge with failing or missing required CI checks.
- Do not force-push `main`.
- Database changes require migration review.
- Do not commit, push, merge, deploy, or modify production data unless explicitly instructed.
- Production deployment always requires separate approval.

## 17. Working Method

Before editing:

1. read the authoritative documents;
2. inspect current implementation and recent changes;
3. identify reusable modules;
4. state files to change;
5. state risks;
6. state test plan;
7. wait for approval when scope is broad, destructive, payment-related, migration-related, security-sensitive, or deployment-related.

During implementation:

1. work in small phases;
2. preserve existing behavior unless requirements change it;
3. add or update tests with each behavior change;
4. run relevant lint, type-check, build, migration validation, and tests;
5. avoid unrelated refactors;
6. never invent provider behavior or API contracts;
7. document assumptions and blockers.

After implementation, report:

- files created;
- files modified;
- migrations;
- endpoints changed;
- tests and exact results;
- security controls;
- assumptions;
- remaining blockers;
- recommended next step.

## 18. Current Recommended Work Order

Unless the user approves a different priority:

1. documentation and environment setup;
2. security hardening;
3. reproducible migrations and indexes;
4. critical backend integration tests;
5. Flutter and admin tests;
6. Firebase and Google Maps configuration;
7. restaurant notification provider;
8. Chapa Live Mode confirmation and credentials (eBirr accessed via Chapa aggregation);
9. staging, monitoring, backups, and restore testing;
10. Google Play internal and closed testing;
11. pilot onboarding and go/no-go review.
