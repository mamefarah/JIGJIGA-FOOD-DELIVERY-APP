import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding feature flags...');
  const flags = [
    'FOOD_DELIVERY_ENABLED',
    'EBIRR_PAYMENT_ENABLED',
    'GPS_TRACKING_ENABLED',
    'REFUND_FLOW_ENABLED',
    'RESTAURANT_NOTIFICATION_ENABLED',
  ];
  for (const flag of flags) {
    await prisma.featureFlag.upsert({
      where: { name: flag },
      update: {},
      create: { name: flag, isEnabled: false, description: `Controls ${flag}` },
    });
  }

  console.log('Seeding admin user...');
  const passwordHash = await bcrypt.hash('Admin@12345', 12);
  const admin = await prisma.user.upsert({
    where: { email: 'admin@jigjiga.local' },
    update: {},
    create: {
      email: 'admin@jigjiga.local',
      phone: '+2510900000001',
      name: 'System Admin',
      passwordHash,
      role: 'SUPER_ADMIN',
    },
  });
  console.log(`Admin created: ${admin.email}`);

  console.log('Seeding test restaurant...');
  await prisma.restaurant.upsert({
    where: { id: 'test-restaurant-001' },
    update: {},
    create: {
      id: 'test-restaurant-001',
      name: 'Jigjiga Kitchen (Test)',
      phone: '+2510900000002',
      whatsappPhone: '+2510900000002',
      address: 'Jigjiga City Center',
      lat: 9.3516,
      lng: 42.7945,
      commissionRate: 0.08,
      categories: {
        create: [{
          name: 'Main Dishes',
          menuItems: {
            create: [
              { name: 'Chicken Tibs', price: 150, description: 'Spiced grilled chicken' },
              { name: 'Beef Stew', price: 130, description: 'Slow-cooked beef in berbere sauce' },
            ],
          },
        }],
      },
    },
  });

  console.log('Seed complete.');
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
