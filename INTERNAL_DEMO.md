# Internal Demo Script — Mock APK Sprint

**THIS IS NOT A PRODUCTION RELEASE.** This is an internal test of the mock e2e flow using `MockEbirrAdapter` and stub restaurant notifications. No real money moves. No real WhatsApp/SMS is sent.

## Setup

1. Run `npx prisma db seed` in `backend/` to seed demo accounts and restaurants.
2. Start the backend: `npm run start:dev` in `backend/`.
3. Set `MOCK_EBIRR_DEFAULT_STATUS=PAID` in `.env` (default).
4. Install the APKs on an Android device (see `SETUP.md`).

---

## Test Script

### 1. Customer Places an Order

1. Open the **Jigjiga Food** app.
2. Log in: `customer@jigjiga.local` / `Customer@12345`.
3. Browse to **Jigjiga Kitchen** → tap a menu item → add to cart.
4. Go to cart → tap **Checkout**.
5. Enter a delivery address → tap **Pay with eBirr**.
6. The **Mock Payment Screen** appears (DEMO badge visible).
7. After ~5 seconds: "Payment Confirmed (Mock)" → auto-navigates to order tracking.
8. Order tracking shows status: **CONFIRMED**.

**Backend verification:** The mock verification worker sets the payment to PAID within 5s, transitions order to CONFIRMED, and triggers a stub restaurant notification log entry.

### 2. Admin Advances Restaurant Workflow

1. Open the admin portal (`http://localhost:5173`) or use API directly.
2. Log in: `admin@jigjiga.local` / `Admin@12345`.
3. Go to **Orders** — find the new order in CONFIRMED status.
4. Click **Mark Notified** → status becomes `RESTAURANT_NOTIFIED`.
5. Click **Mark Preparing** → status becomes `RESTAURANT_PREPARING`.
6. Click **Mark Ready** → status becomes `READY_FOR_PICKUP`.

### 3. Admin Assigns Rider

1. Still in the admin portal on the order.
2. Use **Assign Rider** with rider account user ID (find via DB or API).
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
5. MockEbirrAdapter returns a mock refund confirmation.

---

## What to Verify

- [ ] Customer can browse restaurants and menu items.
- [ ] Checkout creates an order and initiates mock payment.
- [ ] Mock Payment Screen shows DEMO badge and auto-completes.
- [ ] Order status transitions to CONFIRMED after backend verification.
- [ ] Admin portal shows the order with action buttons.
- [ ] All restaurant workflow transitions work without errors.
- [ ] Rider app shows assigned order.
- [ ] Rider can advance through RIDER_ACCEPTED → DELIVERED.
- [ ] Unit economics are recorded on DELIVERED.

---

## Known Demo Limitations

- Maps show "Developer Error" watermark — stub Maps API key only. Text tracking still works.
- Push notifications are disabled — stub Firebase config. Status changes visible by refreshing.
- Restaurant notifications are logged only — no real WhatsApp/SMS sent.
- eBirr URL cannot be opened — MockPaymentScreen simulates it in-app.
- No live eBirr integration — MockEbirrAdapter only.
- All credentials are demo/weak — never use outside this environment.
