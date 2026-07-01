# Internal Demo Script — Mock APK Sprint

**THIS IS NOT A PRODUCTION RELEASE.** This is an internal test of the mock e2e flow using `MockEbirrAdapter` and stub restaurant notifications. No real money moves. No real WhatsApp/SMS is sent.

---

## Setup

1. Start the backend (Docker or manual — see `SETUP.md`).
2. Confirm `DEMO_MODE=true` and `MOCK_EBIRR_DEFAULT_STATUS=PAID` are set.
3. For Android emulator: set `MOCK_PAYMENT_BASE_URL=http://10.0.2.2:3000`.
   For a real device on LAN: set `MOCK_PAYMENT_BASE_URL=http://<host-LAN-IP>:3000`.
4. Install the APKs on an Android device (see `SETUP.md`).

---

## Test Script

### 1. Customer Places an Order

1. Open the **Jigjiga Food** app.
2. Log in: `customer@jigjiga.local` / `Customer@12345`.
3. Browse to **Jigjiga Kitchen** → tap a menu item → add to cart.
4. Go to cart → tap **Checkout**.
5. Enter a delivery address → tap **Pay with eBirr**.
6. The device **browser opens** to the mock payment page at `MOCK_PAYMENT_BASE_URL/api/v1/payments/mock-pay?ref=MOCK-…`.
7. The mock payment page shows three buttons: **Complete Payment (PAID)**, **Simulate Failure (FAILED)**, **Simulate Expiry (EXPIRED)**.
8. Tap **Complete Payment** → browser shows "Payment done" confirmation.
9. Return to the app — the checkout screen navigates to order tracking.
10. Order tracking shows status: **CONFIRMED**.

> **How it works:** The mock payment page is served by the NestJS backend (`GET /api/v1/payments/mock-pay`). It stores the chosen outcome in `MockEbirrAdapter`'s in-memory store. The payment verification worker polls `getTransactionStatus`, finds `PAID`, and transitions the order to `CONFIRMED`. This exercises the same `launchUrl` + polling path that live eBirr will use — no client-side branching.

### 2. Admin Advances Restaurant Workflow

1. Open the admin portal (`http://localhost:8080` via Docker, or `http://localhost:5173` for local dev).
2. Log in: `admin@jigjiga.local` / `Admin@12345`.
3. Go to **Orders** — find the new order in CONFIRMED status.
4. Click **Mark Notified** → status becomes `RESTAURANT_NOTIFIED`.
5. Click **Mark Preparing** → status becomes `RESTAURANT_PREPARING`.
6. Click **Mark Ready** → status becomes `READY_FOR_PICKUP`.

### 3. Admin Assigns Rider

1. Still in the admin portal on the order.
2. Use **Assign Rider** with rider account user ID (find via DB or the Users API).
3. Status becomes `RIDER_ASSIGNED`.

### 4. Rider Accepts and Delivers

1. Open the **Jigjiga Rider** app.
2. Log in: `rider@jigjiga.local` / `Rider@12345`.
3. See the assigned order in the active orders list.
4. Tap **Accept** → `RIDER_ACCEPTED`.
5. Pick up order → tap **Picked Up** → `PICKED_UP`.
6. On the way → tap **On the Way** → `ON_THE_WAY`.
7. Delivered → tap **Delivered** → `DELIVERED`.

### 5. Rejection + Refund Flow (Optional)

1. Place a new order and advance to any restaurant status.
2. Click **Reject** in admin portal → `REJECTED_BY_RESTAURANT`.
3. Click **Require Refund** → `REFUND_REQUIRED`.
4. Use the Refunds section in admin portal (or `POST /api/v1/refunds`) to initiate refund.
5. `MockEbirrAdapter.cancelTransaction` returns a mock refund confirmation.

---

## What to Verify

- [ ] Customer can browse restaurants and menu items.
- [ ] Checkout creates an order and initiates mock payment.
- [ ] Browser opens to `MOCK_PAYMENT_BASE_URL/api/v1/payments/mock-pay?ref=MOCK-…`.
- [ ] Clicking "Complete Payment" transitions order to CONFIRMED within ~30 seconds.
- [ ] Clicking "Simulate Failure" leaves order in PAYMENT_FAILED.
- [ ] Admin portal shows the order with correct status and action buttons.
- [ ] All restaurant workflow transitions work without errors.
- [ ] Rider app shows assigned order.
- [ ] Rider can advance through RIDER_ACCEPTED → DELIVERED.
- [ ] Unit economics are recorded on DELIVERED (check `/api/v1/unit-economics` or admin portal).
- [ ] Swagger UI is reachable at `http://localhost:3000/api/docs` (or `http://localhost:8080/api/docs` via Docker).

---

## Known Demo Limitations

- Maps show "Developer Error" watermark — stub Maps API key only. Text-based tracking still works.
- Push notifications are disabled — stub Firebase config. Status changes visible by refreshing.
- Restaurant notifications are logged to console only — no real WhatsApp/SMS sent.
- No live eBirr integration — `MockEbirrAdapter` only. Live adapter blocked on eBirr merchant support confirmation (PRD §14).
- All credentials are demo/weak — never use outside this environment.
- Artifact uploads in CI use `continue-on-error: true` due to free-tier storage quota; check the build step log if no artifact appears.
