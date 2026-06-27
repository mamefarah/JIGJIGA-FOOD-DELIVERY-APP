# Local Setup Guide

This guide covers setting up the Jigjiga Food Delivery backend for local development and the Mock APK Sprint demo.

## Prerequisites

- Node.js 20+
- PostgreSQL 14+
- npm

## Backend

```bash
cd backend
cp .env.example .env
# Edit .env — set DATABASE_URL, JWT_SECRET
npm install
npx prisma migrate dev
npx prisma db seed
npm run start:dev
```

API runs on `http://localhost:3000/api/v1`.

### Environment Variables

Key variables in `.env`:

| Variable                       | Description                                          | Demo value         |
|-------------------------------|------------------------------------------------------|--------------------|
| `DATABASE_URL`                | PostgreSQL connection string                         | See .env.example   |
| `JWT_SECRET`                  | JWT signing key (change in production)               | See .env.example   |
| `MOCK_EBIRR_DEFAULT_STATUS`   | Status MockEbirrAdapter returns (PAID \| FAILED)     | `PAID`             |
| `PAYMENT_VERIFICATION_TIMEOUT_MS` | Polling timeout for payment verification        | `1800000` (30 min) |
| `DELIVERY_BASE_FEE`           | Base delivery fee in ETB                             | `30`               |
| `DELIVERY_PER_KM_FEE`        | Per-km delivery surcharge in ETB                     | `8`                |
| `DELIVERY_MINIMUM_FEE`       | Minimum delivery fee in ETB                          | `50`               |
| `RIDER_BASE_PAY`             | Rider base pay per delivery in ETB                   | `25`               |

### Feature Flags

The seed enables all 5 flags for the demo. **Production default: `isEnabled: false`**.

```
FOOD_DELIVERY_ENABLED
EBIRR_PAYMENT_ENABLED
GPS_TRACKING_ENABLED
REFUND_FLOW_ENABLED
RESTAURANT_NOTIFICATION_ENABLED
```

Toggle via the admin portal or directly: `PATCH /api/v1/feature-flags/:name`

## Admin Portal

```bash
cd admin-portal
npm install
npm run dev
```

Opens at `http://localhost:5173`. Log in with `admin@jigjiga.local` / `Admin@12345`.

## Flutter Apps (Analysis Only — APK builds via CI)

Flutter is not required for backend or portal development. The CI builds the APKs.

If you have Flutter 3.x installed:
```bash
cd customer-app && flutter pub get && flutter analyze
cd rider-app && flutter pub get && flutter analyze
```

## APK Installation (from CI artifacts)

1. Go to the GitHub Actions run for this branch.
2. Download `customer-app-debug` and `rider-app-debug` artifacts.
3. Extract the `.apk` file.
4. Enable "Install from unknown sources" on your Android device.
5. Transfer and install the APK.

See `DEMO_ACCOUNTS.md` for login credentials and `INTERNAL_DEMO.md` for the test script.
