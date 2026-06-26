# CLAUDE.md

## Project Identity

This repository contains **Jigjiga Food Delivery**, a modular food-delivery extension of the existing Jigjiga Moto Deliver platform.

The controlling product specification is:

- `PRD-v2.1.md`

Read that file before proposing architecture, editing code, creating migrations, or planning sprints.

---

## Primary Goal

Build a secure, scalable, auditable, and financially sustainable food-delivery system for Jigjiga City using:

- NestJS + TypeScript backend
- PostgreSQL + Prisma
- Flutter customer and rider apps
- React/Vite admin portal
- eBirr online pre-payment only
- GPS delivery tracking
- FCM notifications
- Google Play internal and closed testing

Reuse existing Jigjiga Moto Deliver modules where possible. Do not rebuild authentication, rider profiles, GPS, admin shell, or shared infrastructure without a documented reason.

---

## Non-Negotiable Business Rules

1. No verified eBirr payment means no confirmed order.
2. Cash on Delivery is prohibited.
3. Riders never collect cash.
4. Restaurants must not prepare unpaid or unverified orders.
5. One active payment intent per order.
6. Payment initiation and refunds must be idempotent.
7. Customers may access only their own resources.
8. Riders may access only explicitly assigned resources.
9. Refunds require authorized admin roles and full audit logs.
10. Existing parcel-delivery functionality must not be broken.

---

## Required Payment Flow

```text
PENDING_PAYMENT
  -> AWAITING_VERIFICATION
  -> CONFIRMED / PAYMENT_FAILED / EXPIRED
```

Late-confirmation flow:

```text
LATE_CONFIRMED
  -> REFUND_REQUIRED
  -> REFUND_PENDING
  -> REFUNDED / REFUND_FAILED
```

Do not infer payment success from the mobile redirect, browser close, or app resume event. The NestJS backend is the source of truth.

---

## eBirr Integration Guardrails

Treat these as provisional until confirmed in writing by eBirr merchant support:

- Callback/webhook/IPN availability
- `Authorization-token` authentication header
- `/api/v2/merchant/transaction-info`
- `POST /api/v2/merchant/payment/cancel`
- Reversal eligibility window
- Sandbox credentials and test process

If sandbox access is unavailable, implement a provider interface and mock adapter. Do not label the live integration complete.

Never expose eBirr credentials to Flutter or the admin browser.

---

## Required Reliability Controls

Implement and preserve:

- Escalating payment-verification worker
- Every-2-hours pilot reconciliation sweep
- Nightly reconciliation at 11:59 PM
- Late-confirmed payment refund queue
- One-active-payment-intent constraint
- Idempotency keys
- Transactional state transitions
- Retry limits and backoff
- eBirr outage kill switch
- Safe feature-flag failure messages

---

## Restaurant Operations

Every `PAID + CONFIRMED` order must trigger a restaurant notification through WhatsApp or SMS.

Required flow:

```text
CONFIRMED
  -> RESTAURANT_NOTIFIED
  -> RESTAURANT_PREPARING
  -> READY_FOR_PICKUP
```

Failure flow:

```text
REJECTED_BY_RESTAURANT
  -> REFUND_REQUIRED
```

Admin phone confirmation is the MVP fallback when no restaurant response is received.

---

## Security Requirements

Every sensitive route must enforce both role-based and object-level authorization.

Examples:

- Customer order/payment/tracking routes: owner only
- Rider order routes: assigned rider only
- Rider location updates: active assigned delivery only
- Refund routes: authorized admin only
- Audit/refund-risk reports: Super Admin where specified

Always validate:

- Authentication
- Role
- Ownership or assignment
- Current state transition
- Input DTO
- Idempotency
- Audit event

Never rely only on hidden UI buttons for authorization.

---

## Data and Migration Safety

Use, where practical:

- Separate PostgreSQL schema for food-delivery data
- Staging before production
- Backups before migrations
- Reversible migrations
- Feature flags
- No destructive live migration without explicit approval and backup

Required feature flags:

```text
FOOD_DELIVERY_ENABLED
EBIRR_PAYMENT_ENABLED
GPS_TRACKING_ENABLED
REFUND_FLOW_ENABLED
RESTAURANT_NOTIFICATION_ENABLED
```

---

## Refund Controls

Refund operations must:

- Validate eligibility
- Require a reason
- Be idempotent
- Record provider request and response
- Record admin operator ID
- Notify customer
- Create immutable audit history

Flag suspicious cases:

- More than 3 refunds by one admin per day
- Repeated rider, restaurant, or customer refund patterns
- Refund after `PICKED_UP`
- Refund after `ON_THE_WAY`
- Refund amount above configured threshold

---

## Unit Economics

Store per delivered order:

- Delivery fee
- Restaurant commission
- Rider pay
- Platform/service fee
- eBirr transaction cost
- Map/API cost allocation
- Refund-cost allocation
- Support/admin allocation
- Contribution margin

Pilot target: at least 70% of delivered orders must have positive contribution margin.

Do not hard-code provisional commercial values unless explicitly instructed. Put them in configuration or admin settings.

---

## Working Method

Before editing:

1. Read `PRD-v2.1.md`.
2. Inspect the repository structure and current implementation.
3. Identify reusable modules.
4. Produce a concise gap analysis.
5. Propose phased work and risks.
6. Wait for approval if the requested scope is broad or destructive.

During implementation:

1. Work in small, reviewable phases.
2. Preserve existing behavior unless the PRD explicitly changes it.
3. Add or update tests with each behavior change.
4. Run relevant lint, type-check, build, and tests.
5. Avoid unrelated refactors.
6. Never invent provider behavior or API contracts.
7. Document assumptions and blockers.

After implementation, report:

- Files created
- Files modified
- Database migrations
- API endpoints added or changed
- Tests run and results
- Security controls added
- Assumptions
- Remaining blockers
- Recommended next step

Do not commit, push, merge, deploy, or modify production data unless explicitly instructed.

---

## First-Session Instruction

When first opened in Claude Code, begin with:

> Read `PRD-v2.1.md` and `CLAUDE.md` completely. Inspect the repository before changing files. Produce a gap analysis between the current implementation and PRD v2.1, followed by a phased implementation plan. Do not modify code yet.
