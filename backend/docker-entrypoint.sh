#!/bin/sh
set -e

echo "Running database migrations..."
npx prisma migrate deploy

if [ "$DEMO_MODE" = "true" ]; then
  echo "DEMO_MODE=true — seeding demo accounts and feature flags..."
  npx ts-node prisma/seed.ts
fi

echo "Starting backend..."
exec node dist/main
