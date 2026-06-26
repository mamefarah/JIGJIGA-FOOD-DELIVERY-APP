# JIGJIGA FOOD DELIVERY APP

## PRD v2.2 — Pilot Readiness Alignment

**Status:** Proposed amendment  
**Current phase:** Pilot Readiness  
**Base specification:** `docs/PRD-v2.1.md`

Where this amendment conflicts with PRD v2.1, this amendment governs. All unchanged PRD v2.1 requirements remain binding.

## 1. Purpose

This amendment aligns project governance with the implementation now merged into `main`. It does not expand MVP scope. It clarifies the current architecture, release gates, completion claims, security, testing, migration safety, and pilot blockers.

## 2. Current Baseline

The primary development baseline is this repository: `mamefarah/JIGJIGA-FOOD-DELIVERY-APP`.

It contains the NestJS backend, PostgreSQL/Prisma data layer, Flutter customer and rider apps, React/Vite admin portal, and payment, reconciliation, refund, GPS, notification, feature-flag, kill-switch, audit, and unit-economics modules.

The ZIP-based Jigjiga Express repository is not a production baseline. Selected UI ideas or assets may be adapted after review. Its mock-only architecture, ZIP source management, Cash on Delivery, extra payment rails, and single-app multi-role design must not be imported.

## 3. Architecture Decision

This repository is the approved development baseline.

The system must remain capable of future integration with the existing Jigjiga Moto Deliver platform, but reuse must not be claimed until the relevant source code, database contracts, authentication model, rider profiles, GPS components, and deployment environment have been inspected and approved.

Until then:

- isolate food-delivery data where practical;
- use stable interfaces for shared authentication, rider, GPS, and reporting capabilities;
- do not perform destructive migration into an existing Moto Deliver database;
- document every future integration decision in an Architecture Decision Record;
- do not break existing parcel-delivery functionality.

## 4. Source of Truth

Authoritative documents:

1. `docs/PRD-v2.1.md` — base specification;
2. `docs/PRD-v2.2.md` — current amendment;
3. `CLAUDE.md` — engineering execution rules.

The root `PRD-v2.1.md` file is a navigation pointer only. If code and documentation conflict, stop and report the conflict before changing behavior.

## 5. Scope Controls

The following remain outside MVP:

- Cash on Delivery;
- a second payment rail;
- restaurant self-service portal;
- automated or AI dispatch;
- ratings, loyalty, promo codes, subscriptions, and corporate accounts;
- multi-city rollout;
- public production release before pilot validation.

Customer and rider apps must contain no cash-collection workflow.

## 6. Completion Labels

A feature must not be called complete when it uses a mock provider, lacks required credentials, depends on unconfirmed provider behavior, is not connected to the backend, lacks required tests, has not built successfully, or lacks required migrations.

Use these labels:

- **Implemented:** code exists and automated checks pass.
- **Integrated:** the real external service or production-equivalent sandbox is connected and verified.
- **Pilot-ready:** operational procedures, monitoring, rollback, security, and end-to-end tests pass.
- **Production-ready:** all production gate requirements pass.

The current eBirr and WhatsApp/SMS implementations are not integrated while they use mocks or stubs.

## 7. State Ownership

The backend is the source of truth for payment and order states. Mobile apps and the admin portal must not infer payment success.

Primary order path:

```text
PENDING_PAYMENT
  -> AWAITING_VERIFICATION
  -> CONFIRMED
  -> RESTAURANT_NOTIFIED
  -> RESTAURANT_PREPARING
  -> READY_FOR_PICKUP
  -> RIDER_ASSIGNED
  -> RIDER_ACCEPTED
  -> PICKED_UP
  -> ON_THE_WAY
  -> DELIVERED
```

Refund paths:

```text
LATE_CONFIRMED -> REFUND_REQUIRED
REJECTED_BY_RESTAURANT -> REFUND_REQUIRED
REFUND_REQUIRED -> REFUND_PENDING -> REFUNDED / REFUND_FAILED
```

Every transition must validate authentication, role, ownership or assignment, current state, requested next state, idempotency, and audit requirements. Related payment and order updates must be transactional.

## 8. Restaurant Operations

The MVP uses an admin-mediated restaurant workflow:

1. A verified paid order becomes `CONFIRMED`.
2. The backend attempts WhatsApp or SMS notification and records the result.
3. The admin follows up by phone if no acknowledgment is received within the configured time.
4. The admin records `RESTAURANT_PREPARING`, `READY_FOR_PICKUP`, or `REJECTED_BY_RESTAURANT`.
5. A paid rejected order must enter `REFUND_REQUIRED`.

The pilot must configure acknowledgment time, preparation time, escalation contact, unavailable-item handling, and rejection/refund procedure.

## 9. Commercial Configuration

Commercial values must be configurable and versioned, not permanent source-code constants.

This includes delivery fees, rider pay, restaurant commission, platform fee, eBirr cost, map cost, refund allocation, support allocation, and risk thresholds.

Each order must preserve the rates applied to it so later configuration changes do not alter historical reports. PRD v2.1 amounts remain pilot placeholders only.

## 10. Security Controls

Before closed alpha, require:

- startup validation of critical environment variables;
- explicit access-token expiry policy;
- rate limiting on login, registration, payment, refund, and reconciliation routes;
- strict CORS allowlist;
- Helmet or equivalent security headers;
- DTO validation on all write endpoints;
- object-level authorization;
- audit logging for sensitive actions;
- secret and sensitive-log redaction;
- no secrets committed to Git;
- dependency and vulnerability scanning.

If eBirr supports callbacks or webhooks, verify authenticity and replay protection. Review admin token storage before pilot; secure HTTP-only cookies are preferred where practical.

## 11. Data and Migration Safety

Before staging deployment:

- commit reproducible Prisma migrations;
- document forward and rollback procedures;
- test migrations on clean and representative databases;
- create and verify a backup;
- add required indexes;
- define retention for rider locations, provider payloads, and audit logs;
- prohibit destructive live migrations without explicit approval.

## 12. Test Gates

Minimum backend tests:

- cross-customer access is denied;
- riders cannot access or update unassigned orders;
- unauthorized admins cannot refund;
- menu items belong to the selected restaurant;
- duplicate payment initiation is safe;
- duplicate refund is blocked;
- feature flags fail safely;
- no COD or non-eBirr payment path exists;
- late confirmation enters refund handling;
- restaurant rejection enters refund handling;
- refund completion notifies the customer.

Flutter changes require unit or widget tests. Critical checkout, app-resume verification, order tracking, GPS lifecycle, role restrictions, and terminal polling must be covered before pilot.

Admin operational workflows require component or end-to-end tests.

A PR must not merge unless required lint, type-check, build, migration validation, and tests pass. Skipped checks must be disclosed and approved.

## 13. Release Gates

### Internal Demo

- mock eBirr clearly labelled;
- local end-to-end happy path works;
- CI is green;
- no claim of real payment capability.

### Closed Alpha

- staging environment exists;
- environment and secret documentation exists;
- Firebase and Google Maps are configured;
- security hardening is complete;
- migrations are committed and tested;
- critical automated tests pass;
- Google Play internal testing is configured.

### Pilot Launch

- written eBirr merchant confirmation received;
- live or approved sandbox adapter verified end to end;
- real restaurant notification provider tested;
- payment, reconciliation, refund, and restaurant-rejection E2E tests pass;
- monitoring, backups, restore test, and incident procedures are active;
- Google Play closed testing is complete;
- pilot restaurants and riders are onboarded;
- commercial rates and operational procedures are approved;
- go/no-go approval is recorded.

### Production

- pilot exit report approved;
- positive unit-economics targets sustained;
- security and reliability reviews completed;
- deployment and rollback runbooks tested;
- Google Play production approval obtained;
- formal production sign-off recorded.

## 14. Current Pilot Blockers

1. Written eBirr merchant confirmation.
2. Live eBirr adapter and production-equivalent testing.
3. Real WhatsApp/SMS restaurant notification provider.
4. Firebase credentials and delivery testing.
5. Google Maps configuration.
6. Staging and deployment design.
7. Reproducible migrations and backup/restore testing.
8. Integration and end-to-end test coverage.
9. Security hardening and monitoring.
10. Google Play internal and closed testing.
11. Pilot onboarding and operational procedures.

## 15. eBirr Confirmation Gate

Do not invent or assume the final eBirr contract. Written confirmation is required for sandbox access, authentication, payment initiation, `approvedUrl`, transaction status, callbacks or IPN, signature rules, expiry, retries, refunds, fees, settlement, reconciliation, and production onboarding.

Until confirmed, retain `MockEbirrAdapter` and label the integration as mocked.

## 16. Change Governance

Broad, destructive, payment-related, security-sensitive, migration, or deployment work requires:

1. gap analysis;
2. proposed files and design;
3. risk assessment;
4. test plan;
5. approval before implementation;
6. dedicated branch and pull request;
7. green CI;
8. implementation report;
9. separate approval before production deployment.
