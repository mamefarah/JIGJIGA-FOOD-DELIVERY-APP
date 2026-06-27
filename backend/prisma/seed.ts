/**
 * DEMO / DEVELOPMENT SEED
 *
 * This script seeds the database with demo accounts and sample restaurants for
 * local development and internal testing of the Mock APK Sprint.
 *
 * IMPORTANT — Feature Flags:
 *   All 5 feature flags are ENABLED by this seed for the demo environment.
 *   The conservative production default is `isEnabled: false`. Before deploying
 *   to any shared or production environment, re-evaluate each flag individually.
 *
 * IMPORTANT — Passwords:
 *   All demo accounts use weak passwords (documented in DEMO_ACCOUNTS.md).
 *   Never use these credentials outside a local or internal-testing environment.
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  // ── Feature Flags ──────────────────────────────────────────────────────────
  // Flags are ENABLED when DEMO_MODE=true or NODE_ENV is not 'production'.
  // Production default is false. Use `npm run demo:reset` or set DEMO_MODE=true
  // to enable all flags for local development and internal testing.
  const demoMode =
    process.env.DEMO_MODE === 'true' ||
    (process.env.NODE_ENV !== 'production' && process.env.NODE_ENV != null);
  console.log(
    `Seeding feature flags (${demoMode ? 'ENABLED for demo/dev' : 'DISABLED — production defaults'})...`,
  );
  const flags = [
    { name: 'FOOD_DELIVERY_ENABLED', description: 'Master switch for food-delivery module' },
    { name: 'EBIRR_PAYMENT_ENABLED', description: 'Allow eBirr payment initiation' },
    { name: 'GPS_TRACKING_ENABLED', description: 'Allow rider GPS location updates' },
    { name: 'REFUND_FLOW_ENABLED', description: 'Allow admin-initiated refunds' },
    { name: 'RESTAURANT_NOTIFICATION_ENABLED', description: 'Send WhatsApp/SMS to restaurants on order confirmed' },
  ];
  for (const flag of flags) {
    await prisma.featureFlag.upsert({
      where: { name: flag.name },
      update: { isEnabled: demoMode },
      create: { name: flag.name, isEnabled: demoMode, description: flag.description },
    });
  }

  const hash = (pw: string) => bcrypt.hash(pw, 12);

  // ── Admin accounts ─────────────────────────────────────────────────────────
  console.log('Seeding admin accounts...');

  await prisma.user.upsert({
    where: { email: 'admin@jigjiga.local' },
    update: {},
    create: {
      email: 'admin@jigjiga.local',
      phone: '+2510900000001',
      name: 'Demo Admin',
      passwordHash: await hash('Admin@12345'),
      role: 'ADMIN',
    },
  });

  await prisma.user.upsert({
    where: { email: 'superadmin@jigjiga.local' },
    update: {},
    create: {
      email: 'superadmin@jigjiga.local',
      phone: '+2510900000002',
      name: 'Demo Super Admin',
      passwordHash: await hash('SuperAdmin@12345'),
      role: 'SUPER_ADMIN',
    },
  });

  // ── Customer account ───────────────────────────────────────────────────────
  console.log('Seeding customer account...');
  const customerUser = await prisma.user.upsert({
    where: { email: 'customer@jigjiga.local' },
    update: {},
    create: {
      email: 'customer@jigjiga.local',
      phone: '+2510900000003',
      name: 'Demo Customer',
      passwordHash: await hash('Customer@12345'),
      role: 'CUSTOMER',
    },
  });
  await prisma.customerProfile.upsert({
    where: { userId: customerUser.id },
    update: {},
    create: { userId: customerUser.id },
  });

  // ── Rider account ──────────────────────────────────────────────────────────
  console.log('Seeding rider account...');
  const riderUser = await prisma.user.upsert({
    where: { email: 'rider@jigjiga.local' },
    update: {},
    create: {
      email: 'rider@jigjiga.local',
      phone: '+2510900000004',
      name: 'Demo Rider',
      passwordHash: await hash('Rider@12345'),
      role: 'RIDER',
    },
  });
  await prisma.riderProfile.upsert({
    where: { userId: riderUser.id },
    update: {},
    create: {
      userId: riderUser.id,
      isApproved: true,   // must be true for admin to assign orders
      isSuspended: false,
    },
  });

  // ── Restaurants ────────────────────────────────────────────────────────────
  console.log('Seeding restaurants...');

  await prisma.restaurant.upsert({
    where: { id: 'rest-001' },
    update: {},
    create: {
      id: 'rest-001',
      name: 'Jigjiga Kitchen',
      phone: '+2510900000010',
      whatsappPhone: '+2510900000010',
      address: 'City Center, Jigjiga',
      lat: 9.3516,
      lng: 42.7945,
      commissionRate: 0.08,
      isActive: true,
      isOpen: true,
      categories: {
        create: [
          {
            name: 'Main Dishes',
            menuItems: {
              create: [
                { name: 'Chicken Tibs', price: 150, description: 'Spiced grilled chicken', isAvailable: true },
                { name: 'Beef Stew', price: 130, description: 'Slow-cooked beef in berbere sauce', isAvailable: true },
                { name: 'Lamb Ribs', price: 200, description: 'Grilled lamb ribs with injera', isAvailable: true },
              ],
            },
          },
          {
            name: 'Drinks',
            menuItems: {
              create: [
                { name: 'Fresh Juice', price: 40, description: 'Seasonal fruit juice', isAvailable: true },
                { name: 'Tea', price: 20, description: 'Ethiopian spiced tea', isAvailable: true },
              ],
            },
          },
        ],
      },
    },
  });

  await prisma.restaurant.upsert({
    where: { id: 'rest-002' },
    update: {},
    create: {
      id: 'rest-002',
      name: 'Somali Bites',
      phone: '+2510900000011',
      address: 'Zone 3, Jigjiga',
      lat: 9.3480,
      lng: 42.7900,
      commissionRate: 0.08,
      isActive: true,
      isOpen: true,
      categories: {
        create: [
          {
            name: 'Rice Dishes',
            menuItems: {
              create: [
                { name: 'Basmati Rice with Chicken', price: 180, description: 'Fragrant rice with grilled chicken', isAvailable: true },
                { name: 'Hilib Rice', price: 160, description: 'Somali spiced meat rice', isAvailable: true },
              ],
            },
          },
          {
            name: 'Sides',
            menuItems: {
              create: [
                { name: 'Muufo Bread', price: 30, description: 'Traditional corn flatbread', isAvailable: true },
                { name: 'Salad', price: 35, description: 'Fresh garden salad', isAvailable: true },
              ],
            },
          },
        ],
      },
    },
  });

  await prisma.restaurant.upsert({
    where: { id: 'rest-003' },
    update: {},
    create: {
      id: 'rest-003',
      name: 'Fast Bites Jigjiga',
      phone: '+2510900000012',
      address: 'Zone 1, Main Road, Jigjiga',
      lat: 9.3540,
      lng: 42.7970,
      commissionRate: 0.08,
      isActive: true,
      isOpen: true,
      categories: {
        create: [
          {
            name: 'Burgers & Sandwiches',
            menuItems: {
              create: [
                { name: 'Chicken Burger', price: 120, description: 'Grilled chicken patty in toasted bun', isAvailable: true },
                { name: 'Beef Sandwich', price: 100, description: 'Spiced beef in toasted bread', isAvailable: true },
                { name: 'Veggie Wrap', price: 90, description: 'Fresh vegetables in flatbread', isAvailable: true },
              ],
            },
          },
        ],
      },
    },
  });

  console.log('Seed complete. See DEMO_ACCOUNTS.md for credentials.');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
