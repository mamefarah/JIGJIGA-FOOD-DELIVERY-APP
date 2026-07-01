# Pilot Blockers

These items **must be resolved before any production or closed-beta deployment**.
This list reflects the state after the Mock APK Sprint + Production Hardening (internal demo only).

---

## P0 — Blockers (cannot go live without these)

### 1. Chapa Live Credentials / eBirr Decision
- **Status:** Chapa Test Mode adapter implemented (`PAYMENT_PROVIDER=chapa`). Mock adapter retained (`PAYMENT_PROVIDER=mock`). Live Mode blocked at code level.
- **Blocked by:**
  - Chapa Test Mode credentials (`CHASECK_TEST_*`) obtained from Chapa dashboard and injected via CI/environment secret
  - Chapa webhook secret configured and tested end-to-end
  - Decision on whether to use Chapa as the eBirr gateway or pursue direct eBirr merchant integration
  - If direct eBirr: merchant support must confirm webhook/IPN, auth header, transaction-status, reversal endpoint, and sandbox access in writing
- **Action:** Obtain Chapa Test Mode credentials, set `PAYMENT_PROVIDER=chapa` in staging, run end-to-end checkout test. Do not enable `CHAPA_MODE=live` until Chapa pilot approval.
- **Risk:** All payment flows still use mock until credentials are injected and end-to-end tested.

### 2. Real Firebase Project
- **Status:** Stub `google-services.json` — push notifications disabled.
- **Blocked by:** Firebase project creation with real package names and SHA-1 fingerprints.
- **Action:** Create Firebase project, add Android apps (customer + rider with correct package names), download real `google-services.json`, add to apps (not committed to repo — use CI secrets or secure distribution).
- **Risk:** Customers and riders receive no order status push notifications.

### 3. Real Google Maps API Key
- **Status:** Stub key — maps show "Developer Error" watermark.
- **Blocked by:** Google Cloud Console Maps API key with Android app restrictions.
- **Action:** Create Maps API key, restrict to customer and rider package names, inject via CI secret or build flavor.
- **Risk:** Map-based delivery tracking non-functional; riders cannot see delivery map.

### 4. Android Package Names
- **Status:** Default `com.example.jigjiga_customer` / `com.example.jigjiga_rider` from flutter create.
- **Action:** Set official package names in `android/app/build.gradle` (`applicationId`) before Play Store submission. Update google-services.json and Maps key restrictions to match.

---

## P1 — Required Before Closed Beta

### 5. Restaurant Notification (Real WhatsApp/SMS)
- **Status:** Stub — logs only. No real notification sent.
- **Action:** Integrate Twilio or Africa's Talking in `RestaurantNotificationService`. Test with real restaurant phone numbers.

### 6. Rider GPS Tracking
- **Status:** Backend endpoint exists; Flutter app posts location updates. Not end-to-end tested with real device GPS.
- **Action:** Test on physical device with GPS enabled. Verify customer can see rider location on order tracking screen.

### 7. Refund Execution Against Live Payment Provider
- **Status:** `ChapaAdapter.initiateRefund` implemented; calls `POST /refund` in Test Mode. `getRefundStatus` returns `REFUND_UNKNOWN` — Chapa refund-status endpoint not confirmed for Test Mode.
- **Blocked by:** Item 1 (Chapa credentials + end-to-end test). Verify `POST /refund` behavior in Test Mode and confirm refund-status endpoint before pilot.

### 8. Admin Contact Phone
- **Status:** `ADMIN_CONTACT_PHONE=+251XXXXXXXXX` in `.env.example`.
- **Action:** Set real admin contact phone number in production environment.

### 9. Staging Environment
- **Status:** No staging server. All testing is local.
- **Action:** Deploy backend to a staging server with a real PostgreSQL instance before any external testing.

### 10. Security Audit
- **Status:** Application-level hardening complete (see below). No penetration test performed.
- **Action:** Review all order, payment, and refund endpoints against OWASP Top 10 before production.

---

## P2 — Before Public Launch

- iOS support (currently Android only)
- Production Google Play internal testing track
- GDPR/data retention policy for Ethiopian regulatory compliance
- Real-time order status push via FCM (currently polling)
- Restaurant-facing app or portal
- Rider self-service application/approval flow (currently admin-created accounts only)
- Email/phone verification on registration

---

## ✅ Completed (Production Hardening — merged 2026-07-01)

These items were open in earlier versions of this file and are now resolved:

| Item | Fix |
|------|-----|
| Rate limiting on login, register, payment initiation, and refund endpoints | `@Throttle` applied via `ThrottlerModule`; 10 req/60s on auth, 5 req/60s on payment + refund, 60 req/60s global |
| Helmet security headers | `helmet()` applied in `main.ts` |
| Public RIDER self-registration | `RegisterDto` has no role field; `AuthService.register` hardcodes `CUSTOMER` |
| FCM token DTO validation | `UpdateFcmTokenDto` with `@IsString @MaxLength(512)` |
| Phone format validation | E.164-compatible `@Matches` regex on `RegisterDto` |
| Configurable commission rate per restaurant | `triggerUnitEconomics` reads `restaurant.commissionRate`; no longer hardcoded 0.08 |
| Commission rate snapshotted per order | `UnitEconomics.appliedCommissionRate` column added (migration `20260701000100`) |
| Floating-point money arithmetic | Integer centimes arithmetic in `createOrder`; no IEEE-754 accumulation |
| Order creation atomicity | `createOrder` wraps `foodOrder.create` + `audit.log` in `prisma.$transaction()` |
| Missing DB indexes | `FoodOrder(customerId,status)`, `(riderId,status)`, `(status,createdAt)`; `AuditLog(orderId)`, `(actorId,createdAt)` |
| Payment idempotency | Duplicate `initiatePayment` returns existing active intent without calling provider |
| Refund idempotency | Unique `idempotencyKey` per admin+order; zero-amount guard added |
| 57 unit tests across 8 suites | Ownership, cross-restaurant items, status transitions, idempotency, auth all covered |
| Chapa Test Mode adapter | `PaymentProviderPort` + `ChapaAdapter` + `MockPaymentAdapter`; HMAC-SHA256 webhook; deduplication; `PAYMENT_PROVIDER` env switch; merchant reference `JFD-{orderId8}-{random12}`; 64 tests pass |

---

## Summary

| Priority | Count | Key blocker |
|----------|-------|-------------|
| P0       | 4     | No live eBirr, no Firebase, no Maps |
| P1       | 6     | Notifications, GPS test, staging, pentest |
| P2       | 7     | iOS, Play Store, compliance, etc. |

**This build is internal demo only.** Do not distribute APKs publicly or process real orders until P0 blockers are resolved.
