# Jigjiga Food Delivery

An online food-delivery service for Jigjiga, Ethiopia. Customers order from local restaurants, pay via eBirr, and track riders in real time.

**Current phase:** Pilot Readiness (internal demo — not yet pilot or production ready).

---

## Architecture

```
┌─────────────────┐   JWT / REST   ┌────────────────────────┐
│  Customer App   │◄──────────────►│                        │
│  (Flutter)      │                │   NestJS Backend        │
└─────────────────┘   JWT / REST   │   PostgreSQL + Prisma  │
┌─────────────────┐◄──────────────►│   (port 3000)          │
│  Rider App      │                │                        │
│  (Flutter)      │   JWT / REST   └────────────────────────┘
└─────────────────┘◄──────────────►┌────────────────────────┐
┌─────────────────┐                │   Admin Portal          │
│  Admin Portal   │                │   (React + Vite)        │
│  (browser)      │                │   (port 5173/8080)      │
└─────────────────┘                └────────────────────────┘
```

**Key backend modules:** auth, orders, payments (eBirr port + mock adapter), refunds, restaurants, GPS, notifications, reconciliation, unit-economics, feature-flags, kill-switch, audit.

---

## Folder Structure

```
.
├── backend/           NestJS API (Node 20, TypeScript, Prisma 6)
│   ├── prisma/        Schema, migrations, seed
│   └── src/
│       ├── modules/   Feature modules (auth, orders, payments, …)
│       └── main.ts    Entry point
├── customer-app/      Flutter customer app (Android)
├── rider-app/         Flutter rider app (Android)
├── admin-portal/      React + Vite admin portal
├── docker-compose.yml One-command local stack
├── SETUP.md           Detailed local setup guide
├── INTERNAL_DEMO.md   Mock APK sprint test script
├── DEMO_ACCOUNTS.md   Demo login credentials
└── PILOT_BLOCKERS.md  What must be done before pilot
```

---

## Quick Start (Docker)

```bash
docker compose up --build
```

| Service      | URL                            |
|--------------|-------------------------------|
| Backend API  | http://localhost:3000/api/v1   |
| Swagger UI   | http://localhost:3000/api/docs |
| Admin portal | http://localhost:8080          |

---

## Manual Backend Setup

### Prerequisites
- Node.js 20+, npm
- PostgreSQL 14+

```bash
cd backend
cp .env.example .env      # edit DATABASE_URL and JWT_SECRET
npm install
npx prisma migrate dev    # create tables
DEMO_MODE=true npx ts-node prisma/seed.ts   # seed demo data
npm run start:dev
```

### Key Environment Variables

| Variable | Description | Default |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string | — |
| `JWT_SECRET` | JWT signing key | — |
| `JWT_EXPIRES_IN` | Token lifetime | `7d` |
| `DEMO_MODE` | Enable all feature flags in seed | `false` |
| `MOCK_EBIRR_DEFAULT_STATUS` | Mock payment result (`PAID`/`FAILED`) | `PAID` |
| `MOCK_PAYMENT_BASE_URL` | Base URL for mock payment page | `http://localhost:3000` |
| `SWAGGER_ENABLED` | Expose Swagger at `/api/docs` | `false` |
| `DELIVERY_MINIMUM_FEE` | Fixed delivery fee in ETB | `50` |
| `RIDER_BASE_PAY` | Rider pay per delivery in ETB | `25` |

See `backend/.env.example` for the full list.

### Feature Flags

All 5 flags default to `false` in production. Enable in dev with `DEMO_MODE=true`:

```
FOOD_DELIVERY_ENABLED | EBIRR_PAYMENT_ENABLED | GPS_TRACKING_ENABLED
REFUND_FLOW_ENABLED   | RESTAURANT_NOTIFICATION_ENABLED
```

Toggle via admin portal or `PATCH /api/v1/feature-flags/:name`.

### Database Commands

```bash
npx prisma migrate dev           # apply migrations (dev)
npx prisma migrate deploy        # apply migrations (prod/CI)
npx prisma db seed               # seed (uses DEMO_MODE env)
npm run demo:reset               # reset DB and re-seed (dev only)
```

---

## Admin Portal Setup

```bash
cd admin-portal
npm install
npm run dev        # http://localhost:5173
# or: npm run build && serve dist/
```

---

## Flutter Apps

Flutter 3.24.5 required. APKs are built by CI — Flutter is not needed for backend development.

```bash
# Customer app
cd customer-app && flutter pub get && flutter analyze
flutter build apk --debug --dart-define=APP_ENV=demo

# Rider app
cd rider-app && flutter pub get && flutter analyze
flutter build apk --debug
```

CI artifacts: `customer-app-debug`, `customer-app-release`, `rider-app-debug`, `rider-app-release`.

---

## Testing

```bash
# Backend unit tests
cd backend && npm test

# Backend lint + build
cd backend && npm run lint -- --max-warnings=0 && npm run build

# Flutter static analysis
cd customer-app && flutter analyze
cd rider-app && flutter analyze

# Admin portal build
cd admin-portal && npm ci && npm run build
```

---

## Deployment Notes

> **Not yet production ready.** See `PILOT_BLOCKERS.md` for the full gate list.

- Use `docker compose up --build` for local and staging demos.
- Set `DEMO_MODE=false` in production to keep feature flags disabled by default.
- Admin tokens: review storage before pilot — prefer HTTP-only cookies.
- Enable `SWAGGER_ENABLED=false` in production.
- Add rate limiting on the load balancer in addition to the application-level throttler.

---

## Known Limitations

- **eBirr**: `MockEbirrAdapter` only — blocked on written merchant confirmation (PRD §14).
- **Restaurant notifications**: stub SMS/WhatsApp — blocked on provider credentials.
- **Firebase**: stub `google-services.json` — push notifications disabled in demo.
- **Google Maps**: stub API key — map shows watermark but app does not crash.
- **Rider registration**: no self-service application flow yet — admins create rider accounts.
- **E2E tests**: not yet written — unit tests cover service layer only.

---

## Security Notes

- All payment amounts are calculated server-side; client-supplied prices are ignored.
- Menu items are validated to belong to the selected restaurant on every order.
- Public registration creates `CUSTOMER` accounts only; rider accounts require admin creation.
- Rate limiting: 10 req/60s on login and register; 60 req/60s global.
- Helmet security headers enabled on all routes.
- JWT expiry enforced; tokens not stored in backend state.
- Refunds require admin role and create immutable audit entries.
- Feature flags fail safely (throw `ServiceUnavailableException` when disabled).
- eBirr credentials are never exposed to Flutter or the admin browser.
