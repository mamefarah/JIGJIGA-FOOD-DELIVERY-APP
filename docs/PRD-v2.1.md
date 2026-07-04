# JIGJIGA FOOD DELIVERY APP

## PRD v2.1 Amendment Pack

**Final Sign-Off Addendum After Council / Red-Team Review**

**Status:** Conditionally approved for MVP planning  
**Controlling specification:** This document governs all product, architecture, security, payment, operational, testing, and pilot decisions unless replaced by a formally approved amendment.

> **Amended by PRD v2.2 §3.1 (Payment Gateway Decision):** Chapa is the confirmed payment gateway aggregator used to process eBirr transactions. Provisions below that assumed a direct proprietary eBirr integration (§5.3, §14) are superseded accordingly. eBirr remains the customer-facing payment method and the underlying business rules in §5.1 are unchanged.

---

## 1. Amendment Purpose

PRD v2.1 updates PRD v2 without replacing the entire product definition.

PRD v2 fixed the major architecture gaps around eBirr online pre-payment, refunds, notifications, Google Play testing distribution, reuse of the existing Jigjiga Moto Deliver platform, GPS tracking, and object-level authorization.

The Council and Red-Team review identified remaining operational, financial, and technical risks that must be controlled before sprint planning is locked.

PRD v2.1 adds four core controls:

1. Late-payment reconciliation
2. Restaurant notification
3. eBirr outage kill switch
4. Unit economics annex

It also adds payment idempotency, refund-collusion monitoring, verification UX, database isolation, feature flags, Google Play testing controls, and a mandatory eBirr merchant-support confirmation gate.

---

## 2. Product and Architecture Context

### 2.1 Product Goal

Build a secure, scalable, financially sustainable food-delivery module for Jigjiga City that allows customers to browse restaurants, order food, pay through eBirr, track riders on GPS, and receive delivery through approved riders.

### 2.2 Reuse Architecture

The food-delivery product must be built as a modular vertical extension of the existing Jigjiga Moto Deliver platform.

Reuse the existing:

- NestJS backend
- PostgreSQL database
- Prisma ORM
- Flutter customer and rider applications
- React/Vite admin portal shell
- JWT authentication
- Customer and rider profiles
- Rider approval and suspension controls
- GPS tracking components
- Reporting foundations
- Git and CI workflow

Do not rebuild the platform from zero.

### 2.3 Isolation Requirements

The food module must use, where practical:

- A separate PostgreSQL schema
- A staging environment
- Database backup before migrations
- Migration rollback plans
- Feature flags for all high-risk modules
- No destructive live migration without backup and explicit approval

---

## 3. MVP Scope

### 3.1 Included in MVP

- Customer mobile app
- Rider mobile app
- Admin web portal
- Restaurant and menu management
- Food search, cart, checkout, and ordering
- eBirr online pre-payment only
- Chapa payment gateway aggregator integration (eBirr processed via Chapa; see PRD v2.2 §3.1)
- Redirect-based `checkout_url` payment flow (Chapa's equivalent of the originally-assumed `approvedUrl`)
- `PENDING_PAYMENT` and `AWAITING_VERIFICATION` state engine
- Server-side payment verification and polling
- Late-payment reconciliation jobs
- Online system refund/reversal workflow
- Restaurant WhatsApp or SMS notification
- FCM push notifications
- GPS customer order tracking
- GPS rider location sharing
- Admin rider and delivery tracking
- eBirr outage kill switch
- Payment idempotency and one active payment intent per order
- Refund-collusion monitoring
- Unit economics tracking
- Strict role-based and object-level authorization
- Google Play internal testing
- Google Play closed testing
- Audit logging
- Feature flags

### 3.2 Not Included in MVP

- Cash on Delivery
- A second payment rail
- Restaurant self-service portal or restaurant app
- Automated rider dispatch
- Advanced AI dispatch
- Ratings and reviews
- Promo codes
- Loyalty points
- Subscription plans
- Corporate accounts
- Multi-city rollout
- Public production release before pilot validation
- Advanced fraud-detection engine
- Fully automated dispute resolution

---

## 4. Main User Roles

| Role | Responsibility |
|---|---|
| Customer | Browse restaurants, order food, pay through eBirr, track delivery, receive notifications |
| Rider | Receive assigned paid orders, collect food, share GPS, deliver food, update statuses |
| Admin | Manage restaurants, menus, users, paid orders, riders, tracking, refunds, reports, and outages |
| Super Admin | Review high-risk refunds, audit logs, kill-switch activity, and security-sensitive operations |
| Restaurant | Food provider managed operationally by admin during MVP |

Restaurants do not receive a dedicated portal in MVP. They receive confirmed paid-order notifications through WhatsApp or SMS, with admin phone follow-up when required.

---

## 5. Key Business Rules

### 5.1 eBirr Pre-Payment Only

- eBirr is the exclusive MVP payment rail.
- Chapa is the confirmed payment gateway aggregator used to process eBirr transactions (PRD v2.2 §3.1). eBirr is implemented and operated through Chapa's merchant API, checkout, and webhook contract — not through a direct proprietary eBirr integration.
- No verified payment means no confirmed order.
- Riders never collect cash.
- Restaurants must not prepare unverified orders.
- The customer app must not display Cash on Delivery options.

### 5.2 Payment State Engine

Required primary flow:

```text
CART
  -> PENDING_PAYMENT
  -> AWAITING_VERIFICATION
  -> CONFIRMED / PAYMENT_FAILED / EXPIRED
```

Detailed flow:

1. Customer submits cart.
2. Backend creates an order in `PENDING_PAYMENT`.
3. Backend creates one eBirr payment intent.
4. eBirr returns `approvedUrl`.
5. Customer app opens `approvedUrl` using Android Custom Tabs.
6. Order enters `AWAITING_VERIFICATION`.
7. Backend verifies payment independently.
8. Successful verification sets payment to `PAID` and order to `CONFIRMED`.
9. Failed verification sets payment/order to `PAYMENT_FAILED` or `EXPIRED`.
10. Restaurant notification and rider assignment are blocked until payment is verified.

### 5.3 eBirr Integration Constraints (via Chapa Aggregator)

**Amended by PRD v2.2 §3.1.** eBirr is processed through Chapa, the confirmed payment gateway aggregator, rather than through a direct proprietary eBirr integration. The original endpoint assumptions below (proprietary eBirr Merchant API) are superseded by Chapa's confirmed contract:

- Redirect-based payment using a `checkout_url` returned by Chapa's `POST /transaction/initialize`
- Authentication through an `Authorization: Bearer <CHASECK_TEST_...>` secret-key header (Chapa Test Mode key format)
- Transaction status verification through `GET /transaction/verify/{tx_ref}`
- Refund/reversal request through `POST /refund`
- Asynchronous webhook support **confirmed**: Chapa calls back to `POST /payments/chapa/webhook` with an `x-chapa-signature` HMAC-SHA256 header; the backend never trusts the webhook body alone and always re-verifies via the transaction-status endpoint before changing state
- Chapa Live Mode is not authorized for this project until a separate production safeguard and approval are in place; only `CHAPA_MODE=test` is permitted at the code level

The Chapa refund-status endpoint (a dedicated status check for a previously initiated refund) is not yet confirmed for Test Mode and remains a pilot blocker (see PRD v2.2 §14).

### 5.4 Ghost-Order Mitigation

The app must not assume payment success because the payment page closes or the customer returns to the app.

The customer app must:

- Open the Chapa-hosted checkout (which processes the eBirr payment) through Android Custom Tabs
- Handle deep-link return when available
- Use an `onResume` lifecycle hook
- Query backend for final payment state
- Allow the customer to leave the verification screen safely
- Send FCM notification when final status is known

### 5.5 Escalating Verification Worker

The initial verification worker should poll on an escalating schedule:

- Every 5 seconds for the first 2 minutes
- Every 30 seconds for the next 5 minutes
- Every 2 minutes until the configured timeout

The exact timeout must be configurable and aligned with eBirr merchant guidance.

### 5.6 Late-Payment Reconciliation

A reverse ghost order occurs when the local verification expires but eBirr confirms payment later.

The system must re-query unresolved transactions in these states:

- `PAYMENT_FAILED`
- `EXPIRED`
- `AWAITING_VERIFICATION_TIMEOUT`
- `UNKNOWN`

Minimum schedule:

- Every 2 hours during business hours during pilot
- Nightly at 11:59 PM
- Review unresolved transactions from the preceding 24 hours

Late-confirmed flow:

```text
LATE_CONFIRMED
  -> REFUND_REQUIRED
  -> REFUND_PENDING
  -> REFUNDED / REFUND_FAILED
```

A late-confirmed payment must automatically enter the refund queue and notify the customer.

### 5.7 One Active Payment Intent Per Order

- Each order may have only one active payment intent.
- If the order is `PENDING_PAYMENT` or `AWAITING_VERIFICATION`, the backend must return the existing intent rather than create another.
- Payment initiation must be idempotent.
- Idempotency must be based on order ID, customer ID, attempt number, and provider reference.
- Database constraints and transactional locking should enforce this rule.

### 5.8 Restaurant Notification Rule

Every order with:

```text
Payment status = PAID
Order status = CONFIRMED
```

must trigger a restaurant notification through WhatsApp or SMS.

Required restaurant flow:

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

Notification content must include:

- Order number
- Restaurant name
- Food items and quantities
- Customer delivery area
- Preparation instruction
- Admin contact
- Reply instruction: `READY` or `UNAVAILABLE`

Admin phone confirmation is the fallback when the restaurant does not reply within the configured target time.

### 5.9 eBirr Outage Kill Switch

The admin portal must provide a remotely controlled payment-outage flag.

When enabled:

- Customers may browse restaurants and menus.
- Checkout is disabled.
- New payment requests are blocked.
- Existing paid orders continue processing.
- Pending unpaid orders pause or expire normally.
- Customer app displays a clear service-unavailable banner.
- The action is fully audited.

Required audit fields:

- Admin operator ID
- Reason
- Previous state
- New state
- Start time
- End time
- Customer-facing message

### 5.10 Online Refund Rule

Refunds must be processed digitally through the NestJS backend. The browser must never call Chapa or eBirr directly.

Refund workflow:

1. Authorized admin selects an eligible paid order.
2. Admin provides a refund reason.
3. Backend validates role, object access, status, amount, and idempotency.
4. Backend sends the reversal request to Chapa, which processes the eBirr reversal.
5. Backend records request and response data.
6. Payment becomes `REFUNDED` or `REFUND_FAILED`.
7. Order state updates accordingly.
8. Customer receives an FCM notification.
9. Audit log records the admin operator ID.

### 5.11 Refund-Collusion Monitoring

The system must create a daily refund summary for Super Admin.

Flag at minimum:

- More than 3 refunds by one admin in one day
- Refund amount above configurable daily threshold
- Repeated failed deliveries involving the same rider
- Repeated refund cases involving the same restaurant
- Repeated refunds to the same customer
- Refund after `PICKED_UP`
- Refund after `ON_THE_WAY`

### 5.12 Object-Level Authorization

Every sensitive route must enforce ownership or assignment checks.

Examples:

- Customers may access only their own orders, payments, refunds, and tracking.
- Riders may access only orders assigned to them.
- Riders may submit location only for an active assigned delivery.
- Admins may perform only actions allowed by role and scope.
- Refund actions require an authorized admin role and audit log.
- Super Admin-only reports must not be exposed to regular admins.

Protected resources include orders, payments, refunds, tracking, rider locations, profiles, restaurant records, reports, and audit logs.

---

## 6. System Components

### 6.1 Customer Flutter App

Features:

- Registration and login
- Restaurant listing and search
- Menu browsing
- Cart and quantity management
- Delivery address and GPS pin
- eBirr checkout
- Android Custom Tabs payment launch
- Deep-link return handling
- `onResume` payment refresh
- Verification UX
- FCM notifications
- Order-status timeline
- GPS rider tracking
- Order history
- Profile and support

Verification UX copy states:

- 0-30 seconds: `We are checking your eBirr payment.`
- After 30 seconds: `You can safely leave this screen. We will notify you.`
- After 2 minutes: `Do not pay again. Verification is still in progress.`
- After expiry: `If money was deducted, the system will re-check and process a refund if required.`

Somali-first copy must be completed before pilot.

### 6.2 Rider Flutter App

Features:

- Login and account-status checks
- FCM assignment notifications
- Assigned paid orders only
- Accept order
- Restaurant navigation
- Pickup confirmation
- Active-delivery GPS sharing
- Customer navigation
- Delivery status updates
- Earnings and delivery history
- Profile

The rider app must contain no cash-collection or COD function.

### 6.3 Admin Web Portal

Features:

- Dashboard
- Restaurant and menu management
- Paid-order queue
- `AWAITING_VERIFICATION` monitoring
- Restaurant-notification status
- Rider assignment
- GPS rider and delivery maps
- eBirr payment monitoring
- Refund and reversal controls
- Refund-risk dashboard
- eBirr kill switch
- Customer and rider management
- Reports
- Audit logs
- Feature-flag controls

### 6.4 NestJS Backend

Required modules:

- Authentication and authorization
- Users, customers, riders
- Restaurants, categories, menu items
- Cart and food orders
- eBirr payment provider adapter
- Payment-intent service
- Verification worker
- Reconciliation scheduler
- Refund service
- Restaurant notification service
- FCM notification service
- GPS tracking service
- Feature-flag service
- Unit economics service
- Reporting
- Audit logging

### 6.5 PostgreSQL / Prisma

The data model must support:

- Food orders and order items
- Restaurants, categories, and menu items
- Payment intents and attempts
- Payment verification attempts
- Refunds
- Restaurant notifications
- Rider locations
- Feature flags
- Kill-switch history
- Unit economics per order
- Immutable audit logs

---

## 7. High-Level Workflow

```text
Customer selects restaurant and food
  -> Cart created
  -> Delivery address confirmed
  -> Backend creates PENDING_PAYMENT order
  -> Backend creates one eBirr payment intent
  -> Customer opens approvedUrl
  -> Order becomes AWAITING_VERIFICATION
  -> Backend verifies transaction
  -> Order becomes CONFIRMED or FAILED/EXPIRED
  -> Restaurant receives WhatsApp/SMS notification
  -> Restaurant prepares food
  -> Admin assigns rider
  -> Rider accepts and collects food
  -> Rider GPS becomes visible
  -> Customer and admin track delivery
  -> Rider delivers food
  -> Order becomes DELIVERED
  -> Unit economics and reports update
```

---

## 8. Status Model

### 8.1 Payment Statuses

- `PENDING_PAYMENT`
- `AWAITING_VERIFICATION`
- `PAID`
- `PAYMENT_FAILED`
- `EXPIRED`
- `UNKNOWN`
- `LATE_CONFIRMED`
- `REFUND_REQUIRED`
- `REFUND_PENDING`
- `REFUNDED`
- `REFUND_FAILED`

### 8.2 Order Statuses

- `CART`
- `PENDING_PAYMENT`
- `AWAITING_VERIFICATION`
- `CONFIRMED`
- `RESTAURANT_NOTIFIED`
- `RESTAURANT_PREPARING`
- `READY_FOR_PICKUP`
- `RIDER_ASSIGNED`
- `RIDER_ACCEPTED`
- `PICKED_UP`
- `ON_THE_WAY`
- `DELIVERED`
- `REJECTED_BY_RESTAURANT`
- `FAILED_DELIVERY`
- `CANCELLED`
- `EXPIRED`
- `REFUND_REQUIRED`
- `REFUND_PENDING`
- `REFUNDED`
- `REFUND_FAILED`

---

## 9. Feature Flags

Required flags:

```text
FOOD_DELIVERY_ENABLED
EBIRR_PAYMENT_ENABLED
GPS_TRACKING_ENABLED
REFUND_FLOW_ENABLED
RESTAURANT_NOTIFICATION_ENABLED
```

Disabled features must fail safely and provide a clear user-facing message.

---

## 10. FCM Notifications

### Customer

- Payment verification started
- Payment confirmed
- Payment failed or expired
- Order confirmed
- Restaurant notified
- Restaurant preparing
- Rider assigned
- Food picked up
- Rider on the way
- Rider nearby
- Delivered
- Refund pending
- Refunded
- Refund failed

### Rider

- New assignment
- Reassignment
- Restaurant ready
- Order cancelled
- Admin message
- Delivery issue

### Admin / Super Admin

- Verification stuck
- Late-confirmed payment
- Refund failed
- Refund-risk threshold exceeded
- Rider delayed
- Restaurant unavailable
- eBirr outage

---

## 11. Unit Economics Annex

The system must calculate and store per delivered order:

### Revenue

- Restaurant commission
- Platform service fee
- Delivery margin

### Direct Costs

- Rider pay
- Map/API cost allocation
- eBirr transaction cost
- Refund-cost allocation
- Admin and support allocation

Formula:

```text
Contribution Margin = Platform Revenue - Direct Order Costs
```

Initial pilot placeholders:

- Base delivery fee: 30 ETB
- Distance fee: 8 ETB per km
- Minimum delivery fee: 50 ETB
- Rider pickup allowance: 25 ETB
- Rider distance allowance: 6 ETB per km
- Restaurant commission options: 5%, 8%, or 10%

All values are provisional and must be validated before pilot.

Pilot financial success metric:

> At least 70% of delivered pilot orders must have positive contribution margin after rider pay, map/API cost, payment cost, refund allocation, and support allocation.

Post-pilot metric:

> Average contribution per delivered order must remain positive for three consecutive weeks.

---

## 12. Security and Reliability Requirements

- JWT authentication
- Secure password hashing
- Role-based access control
- Object-level authorization guards
- Input validation
- Secure secret management
- No payment credentials stored in mobile app
- Idempotent payment and refund operations
- Database transactions for state transitions
- Audit logging
- Rate limits on sensitive routes
- Safe retry strategy
- GPS privacy controls
- Backup and restore testing
- Monitoring and alerting

---

## 13. Google Play Testing and Release

Pilot distribution must use:

```text
Development build
  -> Internal testing
  -> Closed testing
  -> Pilot users
  -> Production review
```

Avoid raw APK sideloading for normal pilot users.

The project plan must account for account-specific Google Play testing requirements before public production release.

---

## 14. Required Chapa Merchant Confirmation

**Amended by PRD v2.2 §3.1 — supersedes the original direct-eBirr merchant confirmation gate.** Chapa is the confirmed payment gateway aggregator for eBirr transactions. The following are resolved through Chapa's implemented contract:

1. Callback/webhook support: **confirmed** — Chapa calls back via `POST /payments/chapa/webhook` with HMAC-SHA256 signature (`x-chapa-signature`); implemented and unit-tested.
2. Authentication: **confirmed** — `Authorization: Bearer <CHASECK_TEST_...>` secret-key header.
3. Payment initiation and transaction-status endpoints: **confirmed** — `POST /transaction/initialize`, `GET /transaction/verify/{tx_ref}`.
4. Refund/reversal initiation endpoint: **confirmed** — `POST /refund`.

The following remain open and must be confirmed in writing (via Chapa merchant support or official documentation) before Pilot Launch:

1. Payment reversal/refund eligibility window for eBirr transactions routed through Chapa.
2. The Chapa refund-status endpoint behavior in Test Mode (not yet exposed/confirmed — `getRefundStatus` currently returns `REFUND_UNKNOWN`).
3. Transaction expiry, settlement timing, and retry rules specific to eBirr transactions.
4. Chapa Live Mode onboarding and production credential process.

Decision rules:

- Refund-status endpoint unconfirmed: keep manual/admin-mediated refund verification until confirmed.
- Live Mode not yet approved: keep `CHAPA_MODE=test` and the `mock` provider for all development; do not declare live integration complete.

---

## 15. Testing Requirements

### Customer App

- Registration and login
- Restaurant and menu browsing
- Cart and checkout
- One payment intent only
- approvedUrl launch
- App resume and payment refresh
- Success, failure, timeout, and late confirmation
- FCM notifications
- GPS tracking
- Refund notification

### Rider App

- Authentication and approval checks
- Assigned orders only
- Accept, pickup, on-the-way, delivered
- GPS sharing
- FCM notifications
- No COD features

### Admin Portal

- Restaurant/menu CRUD
- Paid-order queue
- Payment verification monitoring
- Restaurant notification
- Rider assignment
- GPS tracking
- Kill switch
- Refund and reversal
- Refund-risk alerts
- Audit logs
- Feature flags

### Security

- Customer cannot access another customer order
- Rider cannot access another rider order
- Rider cannot update unassigned order
- Unauthorized admin cannot refund
- Duplicate payment initiation is blocked
- Duplicate refund is blocked
- Disabled feature flags fail safely

---

## 16. Pilot Plan

Recommended pilot:

- 5 restaurants
- 5-10 riders
- 20-50 customers
- 1 admin dispatcher
- 1 Super Admin reviewer
- 2-4 weeks

Pilot must validate:

- eBirr payment integrity
- Late-payment reconciliation
- Restaurant response times
- Rider workflow
- GPS tracking
- Refund controls
- FCM delivery
- Unit economics
- Customer comprehension
- Google Play distribution

---

## 17. Sprint 1 Lock Conditions

Sprint 1 may be locked only after:

- PRD v2 base is approved
- PRD v2.1 is accepted
- eBirr merchant-support questions are sent
- eBirr assumptions are marked provisional
- Unit economics placeholders are accepted
- Feature flags are planned
- Restaurant notification procedure is accepted
- Reconciliation worker is in backend scope
- Kill switch is in admin scope
- Payment idempotency is in backend scope
- Refund monitoring is in admin scope
- Database isolation and rollback are planned

---

## 18. Final Summary

Jigjiga Food Delivery is an eBirr-prepaid, GPS-enabled food delivery module built on the existing Jigjiga Moto Deliver platform.

PRD v2.1 requires:

- eBirr payment verification (via Chapa, the confirmed payment gateway aggregator — PRD v2.2 §3.1)
- Late-payment reconciliation
- Restaurant WhatsApp/SMS notification
- Outage kill switch
- Online refund workflow
- Refund-risk monitoring
- One active payment intent per order
- Clear verification UX
- Database isolation
- Feature flags
- Google Play testing
- Unit economics tracking
- Strict authorization and auditing

All development, testing, and pilot decisions must follow this document unless replaced by an approved amendment.
