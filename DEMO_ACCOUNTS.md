# Demo Accounts

**INTERNAL USE ONLY — Development and internal testing environment.**

These credentials are seeded by `backend/prisma/seed.ts` for the Mock APK Sprint.
They are intentionally weak and **must never be used outside a local or
internal-testing environment**.

| Role       | Email                       | Password         |
|------------|-----------------------------|------------------|
| Admin      | admin@jigjiga.local         | Admin@12345      |
| Super Admin| superadmin@jigjiga.local    | SuperAdmin@12345 |
| Customer   | customer@jigjiga.local      | Customer@12345   |
| Rider      | rider@jigjiga.local         | Rider@12345      |

## Notes

- The rider account has `isApproved: true` so admins can assign orders immediately.
- The customer account has a `CustomerProfile` row so order creation works without extra setup.
- All 5 feature flags are `isEnabled: true` in the demo seed. **Production default remains `false`** — re-evaluate each flag individually before deploying to staging or production.

## Seeded Restaurants

| ID       | Name                  | Address                     |
|----------|-----------------------|-----------------------------|
| rest-001 | Jigjiga Kitchen       | City Center, Jigjiga        |
| rest-002 | Somali Bites          | Zone 3, Jigjiga             |
| rest-003 | Fast Bites Jigjiga    | Zone 1, Main Road, Jigjiga  |
