/**
 * REDTEAM verification tests — F5 (refund retries not idempotent against
 * Chapa) and F6 (no network timeout on Chapa HTTP calls).
 *
 * Mocks `global.fetch` — no real network call is made to api.chapa.co.
 */
import { ChapaAdapter } from '../../backend/src/modules/payments/providers/chapa/chapa.adapter';

const config = {
  secretKey: 'CHASECK_TEST_fake_key_for_audit_only',
  mode: 'test' as const,
  apiBaseUrl: 'https://api.chapa.test/v1',
};

describe('F5 — ChapaAdapter.initiateRefund does not forward idempotencyKey to Chapa', () => {
  it('the outgoing refund request body omits idempotencyKey entirely', async () => {
    const capturedBodies: unknown[] = [];
    const fetchMock = jest.fn().mockImplementation((_url: string, init: any) => {
      capturedBodies.push(JSON.parse(init.body));
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ status: 'success', data: { refund_ref: 'R-1' } }),
      });
    });
    (global as any).fetch = fetchMock;

    const adapter = new ChapaAdapter(config as any);
    await adapter.initiateRefund({
      providerRef: 'REF-1',
      merchantReference: 'MREF-1',
      amount: 100,
      reason: 'test',
      idempotencyKey: 'refund:order-1:admin-1',
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = capturedBodies[0] as Record<string, unknown>;
    // CONFIRMED F5: idempotencyKey never reaches Chapa — a retry after an
    // ambiguous failure (e.g. timeout) is indistinguishable from a brand new
    // refund request from Chapa's point of view.
    expect(body).not.toHaveProperty('idempotencyKey');
    expect(Object.keys(body).sort()).toEqual(['amount', 'reason', 'tx_ref'].sort());
  });
});

describe('F6 — ChapaAdapter HTTP calls have no timeout/AbortSignal', () => {
  it('post()/get() never pass a `signal` to fetch, so a hung Chapa response hangs the call indefinitely', async () => {
    let capturedInit: any = null;
    const hangingFetch = jest.fn().mockImplementation((_url: string, init: any) => {
      capturedInit = init;
      // Simulate a hung request: never resolves within the test's lifetime.
      return new Promise(() => {});
    });
    (global as any).fetch = hangingFetch;

    const adapter = new ChapaAdapter(config as any);

    // Race the real call against a short timer. If ChapaAdapter had a
    // timeout, the real call would reject before the timer; instead the
    // timer always "wins" because fetch() never receives an AbortSignal
    // and therefore never gives up on its own.
    const raceResult = await Promise.race([
      adapter
        .getTransactionStatus('MREF-1')
        .then(() => 'chapa-call-settled' as const),
      new Promise((resolve) => setTimeout(() => resolve('timeout-won' as const), 50)),
    ]);

    expect(raceResult).toBe('timeout-won');
    expect(hangingFetch).toHaveBeenCalledTimes(1);
    // CONFIRMED F6: no AbortSignal (or any other timeout mechanism) was
    // passed to fetch — `init` is either undefined or has no `signal` key.
    expect(capturedInit?.signal).toBeUndefined();
  });
});
