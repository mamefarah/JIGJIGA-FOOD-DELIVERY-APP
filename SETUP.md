# Local Setup Guide

This guide covers setting up the Jigjiga Food Delivery stack for local development and the Mock APK Sprint demo.

## One-Command Docker Startup (Recommended for Demo)

```bash
# Start postgres + backend + admin portal
docker compose up --build
```

- Backend API: `http://localhost:3000/api/v1`
- Swagger UI: `http://localhost:3000/api/docs` (gated on `SWAGGER_ENABLED=true`)
- Admin portal: `http://localhost:8080`

`DEMO_MODE=true` is set in `docker-compose.yml`, so the seed runs automatically on first start and all feature flags are enabled.

---

## Manual Setup

### Prerequisites

- Node.js 20+
- PostgreSQL 14+
- npm

### Backend

```bash
cd backend
cp .env.example .env
# Edit .env — set DATABASE_URL, JWT_SECRET
npm install
npx prisma migrate dev
DEMO_MODE=true npx ts-node prisma/seed.ts
npm run start:dev
```

API runs on `http://localhost:3000/api/v1`.

#### Reset Demo State

```bash
cd backend && npm run demo:reset
```

This runs `prisma migrate reset --force` followed by the seed with `DEMO_MODE=true`, restoring all demo accounts, restaurants, and feature flags.

### Admin Portal

```bash
cd admin-portal
npm install
npm run dev
```

Opens at `http://localhost:5173`. Log in with `admin@jigjiga.local` / `Admin@12345`.

---

## Environment Variables

Key variables in `.env` (see `.env.example` for the full list):

| Variable                         | Description                                               | Demo value              |
|----------------------------------|-----------------------------------------------------------|-------------------------|
| `DATABASE_URL`                   | PostgreSQL connection string                              | See .env.example        |
| `JWT_SECRET`                     | JWT signing key (change in production)                    | See .env.example        |
| `DEMO_MODE`                      | Enables all feature flags in seed                         | `true`                  |
| `MOCK_EBIRR_DEFAULT_STATUS`      | Status `MockEbirrAdapter` returns (`PAID` \| `FAILED`)    | `PAID`                  |
| `MOCK_PAYMENT_BASE_URL`          | Base URL for the mock payment page returned to Flutter    | `http://localhost:3000` |
| `SWAGGER_ENABLED`                | Expose Swagger UI at `/api/docs`                          | `true`                  |
| `DELIVERY_MINIMUM_FEE`           | Minimum delivery fee in ETB                               | `50`                    |
| `RIDER_BASE_PAY`                 | Rider base pay per delivery in ETB                        | `25`                    |
| `MAP_API_COST_PER_ORDER`         | Map API cost allocation for unit economics                | `0.5`                   |

### Android Emulator Note

When testing with an Android emulator, the emulator cannot reach `localhost` on the host machine.
Set `MOCK_PAYMENT_BASE_URL=http://10.0.2.2:3000` so the mock payment page URL resolves correctly.
For a real device on the same LAN, use the host machine's LAN IP (e.g., `http://192.168.x.x:3000`).

---

## Feature Flags

The seed enables all 5 flags when `DEMO_MODE=true`. **Production default: `isEnabled: false`**.

```
FOOD_DELIVERY_ENABLED
EBIRR_PAYMENT_ENABLED
GPS_TRACKING_ENABLED
REFUND_FLOW_ENABLED
RESTAURANT_NOTIFICATION_ENABLED
```

Toggle via the admin portal (Feature Flags page) or `PATCH /api/v1/feature-flags/:name`.

---

## Flutter Apps (Analysis Only — APK builds via CI)

Flutter is not required for backend or portal development. The CI builds both debug and release APKs.

If you have Flutter 3.24.5 installed locally:
```bash
cd customer-app && flutter pub get && flutter analyze
cd rider-app && flutter pub get && flutter analyze
```

## APK Installation (from CI artifacts)

1. Go to the GitHub Actions run for this branch.
2. Download `customer-app-debug`, `customer-app-release`, `rider-app-debug`, or `rider-app-release` artifacts.
3. Extract the `.apk` file.
4. Enable "Install from unknown sources" on your Android device.
5. Transfer and install the APK.

> **Note:** Artifact uploads use `continue-on-error: true` because the free GitHub Actions storage
> quota can be exhausted. If no artifact appears, the APK build still succeeded — check the
> "Build debug APK" / "Build release APK" step in the CI log for the file path.

See `DEMO_ACCOUNTS.md` for login credentials and `INTERNAL_DEMO.md` for the test script.
