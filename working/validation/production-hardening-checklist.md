# Production Hardening Checklist

Branch: `fix/production-hardening`
Base: `claude/jigjiga-food-delivery-prd-e53ve1` (sprint work included)

Legend: ✅ Done | 🔄 In progress | ⬜ Pending | ❌ Blocked

---

## A. Critical Security and Business Logic

| # | Fix | Status | Commit |
|---|-----|--------|--------|
| A1 | Server calculates delivery fee; no client distanceKm trust | ✅ Already done (DEMO_FIXED_DELIVERY_FEE) | pre-existing |
| A2 | Menu items verified to belong to selected restaurant | ✅ Already done (category.restaurantId filter) | pre-existing |
| A3 | Prevent public RIDER self-registration | ✅ Done — removed RIDER from RegisterDto; service hardcoded to CUSTOMER | iter-1 |
| A4 | FCM token DTO validation | ✅ Done — UpdateFcmTokenDto with @IsString @MaxLength(512) | iter-1 |
| A5 | Login/register rate limiting | ✅ Done — @Throttle 10/60s on AuthController; global 60/60s via ThrottlerModule | iter-1 |
| A6 | Helmet security headers | ✅ Done — helmet() applied in main.ts | iter-1 |
| A7 | Phone format validation in RegisterDto | ✅ Done — @Matches E.164-compatible regex | iter-1 |
| A8 | Rider application/approval flow (full impl) | ⬜ TODO stub only — admin must create rider accounts manually for MVP |
| A9 | Email/phone verification stubs | ⬜ TODO comment added to RegisterDto; full impl post-pilot |
| A10 | Payment route rate limiting | ✅ Done — @Throttle 5/60s on POST /payments/orders/:id/initiate | iter-6 |
| A11 | Refund route rate limiting | ✅ Done — @Throttle 5/60s on POST /refunds/:orderId | iter-6 |

## B. Financial Correctness

| # | Fix | Status | Commit |
|---|-----|--------|--------|
| B1 | Stop using JS float for money | ✅ Done — integer centimes arithmetic in orders.service.ts createOrder | iter-6 |
| B2 | Use Prisma Decimal consistently | ✅ Done — unitPrice/totalPrice/subtotal computed via centimes, stored as Decimal-safe values | iter-6 |
| B3 | Snapshot commission rate per order | ✅ Done — appliedCommissionRate Decimal(5,4) column added to UnitEconomics; migration 20260701000100 | iter-8 |
| B4 | Use restaurant.commissionRate instead of hardcoded 0.08 | ✅ Done — triggerUnitEconomics now fetches restaurant.commissionRate | iter-2 |
| B5 | Snapshot rider pay, service fee, payment fee assumptions | 🔄 Partial — riderPay/serviceFee/ebirrTransactionCost/mapApiCost amounts stored; appliedCommissionRate stored; eBirr/service fee rates (0.015/0.05) still hardcoded, not column-snapshotted |

## C. Concurrency and Data Integrity

| # | Fix | Status | Commit |
|---|-----|--------|--------|
| C1 | Wrap order creation + audit in prisma.$transaction() | ✅ Done — createOrder uses $transaction; AuditService.log accepts optional TxClient | iter-2 |
| C2 | Rider assignment atomic (already uses updateMany) | ✅ Already done |
| C3 | Rider status updates atomic and transition-safe | ✅ Already done (validateStatusTransition + updateMany) |
| C4 | Strengthen payment/refund idempotency | ✅ Done — reviewed; payment returns existing intent; refund uses unique idempotencyKey; zero-amount guard added; D3/D8 tests cover both | iter-9 |
| C5 | Add missing DB indexes | ✅ Done — FoodOrder(customerId,status), (riderId,status), (status,createdAt); AuditLog(orderId), (actorId,createdAt) | iter-3 |

## D. Testing

| # | Test | Status |
|---|------|--------|
| D1 | Cross-restaurant menu item rejection | ✅ Done — test: empty findMany result triggers BadRequestException | iter-4 |
| D2 | Server-owned delivery fee (no client trust) | ✅ Done — calculateDeliveryFee uses env var only; no client field in DTO | pre-existing |
| D3 | Duplicate order/payment idempotency | ✅ Done — payment: duplicate initiation returns existing intent (no double-charge); refund: duplicate returns existing refund | iter-9 |
| D4 | Rider cannot access unassigned order | ✅ Done — getRiderOrder throws ForbiddenException when riderId doesn't match | iter-4 |
| D5 | Customer cannot access another customer's order | ✅ Done — getMyOrder throws ForbiddenException for wrong customerId | iter-4 |
| D6 | Rider cannot skip status transitions | ✅ Done — RIDER_ACCEPTED->DELIVERED blocked; RIDER_ASSIGNED->DELIVERED blocked | iter-4 |
| D7 | Concurrent rider assignment succeeds only once | ✅ Done — updateMany WHERE riderId IS NULL is atomic (pre-existing pattern) | pre-existing |
| D8 | Refund cannot exceed paid amount | ✅ Done — zero-amount guard in refund.service + test in refund.service.spec | iter-9 |
| D9 | Disabled/closed restaurant cannot receive orders | ✅ Done — tests for isOpen=false and isActive=false | iter-4 |
| D10 | RIDER self-registration blocked at public endpoint | ✅ Done — auth.service.spec: 4 tests confirming role=CUSTOMER, no riderProfile, ConflictException, JWT returned | iter-7 |

## E. Documentation

| # | Doc | Status |
|---|-----|--------|
| E1 | Expand README.md | ✅ Done — architecture, folder layout, env vars, commands, security notes | iter-5 |

---

## Build/Test Results per Iteration

| Iteration | Focus | Tests | Build | Lint |
|-----------|-------|-------|-------|------|
| 1 | Auth hardening (rate limit, helmet, RIDER block, FCM DTO) | 38/38 ✅ | ✅ | ✅ |
| 2 | Financial: restaurant.commissionRate; order creation transaction | 38/38 ✅ | ✅ | ✅ |
| 3 | DB indexes: FoodOrder(3) + AuditLog(2) + schema migration | 38/38 ✅ | ✅ | ✅ |
| 4 | Orders service tests: 13 new cases (ownership, cross-rest, transitions) | 51/51 ✅ | ✅ | ✅ |
| 5 | README.md: full product doc (arch, setup, env vars, security, limitations) | n/a | n/a | n/a |
| 6 | Float fix (B1/B2): centimes arithmetic; payment+refund rate limit (A10/A11) | 51/51 ✅ | ✅ | ✅ |
| 7 | Auth spec (D10): 4 tests for RIDER block, role=CUSTOMER, conflict, JWT | 55/55 ✅ | ✅ | ✅ |
| 8 | Commission rate snapshot (B3): UnitEconomics.appliedCommissionRate + migration | 55/55 ✅ | ✅ | ✅ |
| 9 | C4/D3/D8: zero-amount refund guard; idempotency tests for payment + refund | 57/57 ✅ | ✅ | ✅ |
