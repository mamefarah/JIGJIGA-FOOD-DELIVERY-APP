/**
 * REDTEAM verification test — F10 (seeded "EBIRR_PAYMENT_ENABLED" vs.
 * enforced "PAYMENT_ENABLED" flag-name mismatch).
 *
 * Simulates the real post-seed database state (only a row literally named
 * "EBIRR_PAYMENT_ENABLED" exists, per backend/prisma/seed.ts, with
 * isEnabled=true as in demo mode) and shows that
 * FeatureFlagsService.requireEnabled(FLAGS.PAYMENT_ENABLED) — the exact call
 * PaymentIntentService.initiatePayment makes — still throws
 * ServiceUnavailableException, because the code checks a different literal
 * flag name than the one the seed script writes.
 *
 * No real database is used — PrismaService is replaced with an in-memory
 * stub seeded with exactly the rows `prisma/seed.ts` would produce.
 */
import {
  FeatureFlagsService,
  FLAGS,
} from '../../backend/src/modules/feature-flags/feature-flags.service';

describe('F10 — feature-flag name mismatch reproduction', () => {
  it('after a fresh demo seed (only "EBIRR_PAYMENT_ENABLED" exists), requireEnabled(FLAGS.PAYMENT_ENABLED) still throws', async () => {
    // Exactly what backend/prisma/seed.ts writes for the payment flag in
    // demo mode (isEnabled: true), using the literal name from
    // CLAUDE.md §11 / seed.ts:34 — NOT the string FLAGS.PAYMENT_ENABLED
    // actually resolves to.
    const seededRows = new Map<string, { name: string; isEnabled: boolean }>([
      ['EBIRR_PAYMENT_ENABLED', { name: 'EBIRR_PAYMENT_ENABLED', isEnabled: true }],
      ['FOOD_DELIVERY_ENABLED', { name: 'FOOD_DELIVERY_ENABLED', isEnabled: true }],
    ]);

    const prisma = {
      featureFlag: {
        findUnique: jest.fn().mockImplementation(({ where: { name } }: any) =>
          Promise.resolve(seededRows.get(name) ?? null),
        ),
      },
    };

    const flags = new FeatureFlagsService(prisma as any);

    // Sanity: the flag the code actually checks is the literal string
    // "PAYMENT_ENABLED" (see feature-flags.service.ts FLAGS constant).
    expect(FLAGS.PAYMENT_ENABLED).toBe('PAYMENT_ENABLED');

    // Sanity: the seed script never wrote a row by that name.
    await expect(prisma.featureFlag.findUnique({ where: { name: 'PAYMENT_ENABLED' } })).resolves.toBeNull();

    // CONFIRMED F10: the real call PaymentIntentService.initiatePayment makes
    // throws even though the seed script's own header comment promises "All
    // 5 feature flags are ENABLED by this seed for the demo environment."
    // (Asserted via status code / name rather than importing
    // ServiceUnavailableException directly, to keep this file's module
    // resolution independent of @nestjs/common's location.)
    let caught: any;
    try {
      await flags.requireEnabled(FLAGS.PAYMENT_ENABLED);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeDefined();
    expect(caught.constructor.name).toBe('ServiceUnavailableException');
    expect(caught.getStatus?.()).toBe(503);

    // And confirm the seeded (but never-checked) name WOULD have been
    // enabled, underscoring that this is a naming drift, not an intentional
    // "payments disabled" state.
    await expect(flags.isEnabled('EBIRR_PAYMENT_ENABLED' as any)).resolves.toBe(true);
  });
});
