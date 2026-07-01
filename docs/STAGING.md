# Staging Deployment Guide

This guide covers deploying the Jigjiga Food Delivery backend + admin portal
to a staging server before closed-beta testing.

> **Status:** Configuration is ready. Infrastructure (VPS/VM) must be
> provisioned separately. Do not run external beta tests until staging is
> stood up and verified. See `PILOT_BLOCKERS.md` P1 #9.

---

## Prerequisites

- Linux server (Ubuntu 22.04 LTS recommended), 2 vCPU / 4 GB RAM minimum
- Docker Engine 24+ and Docker Compose v2 (`docker compose`)
- Domain or public IP with HTTPS (Let's Encrypt via Certbot recommended)
- Port 80 and 443 open in the firewall
- Git access to this repository

---

## 1. Clone the repository

```bash
git clone https://github.com/mamefarah/JIGJIGA-FOOD-DELIVERY-APP.git
cd JIGJIGA-FOOD-DELIVERY-APP
```

---

## 2. Configure environment

```bash
cp .env.staging.example .env.staging
nano .env.staging      # fill in every CHANGE_ME value
```

Key values to set:

| Variable | How to generate |
|----------|-----------------|
| `POSTGRES_PASSWORD` | `openssl rand -hex 32` |
| `JWT_SECRET` | `openssl rand -hex 64` |
| `ADMIN_CONTACT_PHONE` | Real admin phone (E.164 format) |
| `MOCK_PAYMENT_BASE_URL` | `https://your-domain.com` |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | From Firebase Console (P0 #2 — skip until resolved) |

---

## 3. Start services

```bash
docker compose -f docker-compose.yml -f docker-compose.staging.yml \
  --env-file .env.staging up -d --build
```

This starts:
- `postgres` — PostgreSQL 16 (no public port exposed in staging)
- `backend` — NestJS on port 3000 (internal only)
- `admin-portal` — Nginx on port 8080

The backend entrypoint runs `prisma migrate deploy` automatically on startup.

---

## 4. Verify the deployment

```bash
# Check containers are running
docker compose ps

# Check backend health
curl http://localhost:3000/health

# Check migrations applied
docker compose exec backend npx prisma migrate status

# Tail logs
docker compose logs -f backend
```

---

## 5. HTTPS with Nginx reverse proxy (recommended)

Install Nginx on the host and Certbot, then create `/etc/nginx/sites-available/jigjiga`:

```nginx
server {
    listen 80;
    server_name your-domain.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name your-domain.com;

    ssl_certificate     /etc/letsencrypt/live/your-domain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/your-domain.com/privkey.pem;

    # Admin portal
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Backend API (direct, for Flutter apps)
    location /api/ {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/jigjiga /etc/nginx/sites-enabled/
sudo certbot --nginx -d your-domain.com
sudo systemctl reload nginx
```

---

## 6. Flutter app configuration for staging

In both Flutter apps, point `ApiClient` to the staging backend URL before
building staging APKs:

```bash
# Customer app
flutter build apk --release \
  --dart-define=API_BASE_URL=https://your-domain.com/api \
  --dart-define=APP_ENV=staging

# Rider app
flutter build apk --release \
  --dart-define=API_BASE_URL=https://your-domain.com/api \
  --dart-define=APP_ENV=staging
```

---

## 7. Seeding staging data

The backend does NOT auto-seed in staging (`DEMO_MODE=false`). Create initial
admin and super-admin accounts via the seed script with staging credentials:

```bash
docker compose exec backend npx ts-node prisma/seed.ts
```

Then immediately change the seeded passwords via the admin portal.

---

## 8. Backups

Before running any migration or before each beta test session:

```bash
# Dump
docker compose exec postgres pg_dump \
  -U $POSTGRES_USER $POSTGRES_DB > backup-$(date +%Y%m%d-%H%M%S).sql

# Restore
docker compose exec -T postgres psql \
  -U $POSTGRES_USER $POSTGRES_DB < backup-YYYYMMDD-HHMMSS.sql
```

---

## 9. Remaining blockers before external testing

See `PILOT_BLOCKERS.md` for the full list. Critical items:

- **P0 #1** — eBirr live integration (currently mock)
- **P0 #2** — Real Firebase project (`FIREBASE_SERVICE_ACCOUNT_JSON`)
- **P0 #3** — Real Google Maps API key in APKs
- **P1 #5** — Real restaurant notification (currently logs only)
- **P1 #10** — Penetration test before exposing to external users
