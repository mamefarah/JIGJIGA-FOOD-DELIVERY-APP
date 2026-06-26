-- Create the food_delivery schema used by Prisma (DATABASE_URL ?schema=food_delivery).
-- The public schema is reserved for existing Jigjiga Moto Deliver parcel tables.
CREATE SCHEMA IF NOT EXISTS food_delivery;
GRANT ALL PRIVILEGES ON SCHEMA food_delivery TO jigjiga;
