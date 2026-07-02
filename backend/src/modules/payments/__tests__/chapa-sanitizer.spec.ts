import {
  sanitizeChapaResponse,
  toSafeChapaErrorCode,
} from '../providers/chapa/chapa-sanitizer';

describe('sanitizeChapaResponse', () => {
  it('keeps allowlisted top-level and data fields', () => {
    const out = sanitizeChapaResponse({
      status: 'success',
      message: 'Charge retrieved',
      data: {
        status: 'success',
        tx_ref: 'JFD-abc-def',
        reference: 'CHP-REF-1',
        amount: 150,
        currency: 'ETB',
        charge: 3.5,
        mode: 'test',
        method: 'telebirr',
        created_at: '2026-07-02T10:00:00Z',
      },
    });

    expect(out).toMatchObject({
      status: 'success',
      message: 'Charge retrieved',
      sanitized: true,
      data: {
        tx_ref: 'JFD-abc-def',
        reference: 'CHP-REF-1',
        amount: 150,
        currency: 'ETB',
        charge: 3.5,
        mode: 'test',
      },
    });
  });

  it('strips customer PII, URLs, and unknown fields', () => {
    const out = sanitizeChapaResponse({
      status: 'success',
      message: 'ok',
      data: {
        tx_ref: 'JFD-abc',
        email: 'customer@example.com',
        first_name: 'Abdi',
        last_name: 'Farah',
        phone_number: '+251900000000',
        checkout_url: 'https://checkout.chapa.co/xyz',
        customization: { title: 'x' },
        meta: { internal: 'y' },
      },
      headers: { authorization: 'Bearer abc' },
    });

    const data = out.data as Record<string, unknown>;
    expect(data.email).toBeUndefined();
    expect(data.first_name).toBeUndefined();
    expect(data.last_name).toBeUndefined();
    expect(data.phone_number).toBeUndefined();
    expect(data.checkout_url).toBeUndefined();
    expect(data.customization).toBeUndefined();
    expect(data.meta).toBeUndefined();
    expect(out.headers).toBeUndefined();
  });

  it('drops nested objects even inside allowlisted keys', () => {
    const out = sanitizeChapaResponse({
      status: 'success',
      data: { tx_ref: { nested: 'object' } },
    });
    expect((out.data as Record<string, unknown>).tx_ref).toBeUndefined();
  });

  it('truncates long strings', () => {
    const out = sanitizeChapaResponse({
      status: 'success',
      message: 'x'.repeat(500),
    });
    expect((out.message as string).length).toBe(200);
  });

  it('handles non-object input safely', () => {
    expect(sanitizeChapaResponse(null)).toEqual({ sanitized: true });
    expect(sanitizeChapaResponse('raw text body')).toEqual({
      sanitized: true,
    });
    expect(sanitizeChapaResponse(42)).toEqual({ sanitized: true });
    expect(sanitizeChapaResponse([{ status: 'x' }])).toEqual({
      sanitized: true,
    });
  });
});

describe('toSafeChapaErrorCode', () => {
  it('maps timeout/abort errors to CHAPA_TIMEOUT', () => {
    const timeout = new Error('The operation was aborted due to timeout');
    timeout.name = 'TimeoutError';
    expect(toSafeChapaErrorCode(timeout)).toBe('CHAPA_TIMEOUT');

    const abort = new Error('aborted');
    abort.name = 'AbortError';
    expect(toSafeChapaErrorCode(abort)).toBe('CHAPA_TIMEOUT');
  });

  it('passes through our own safe CHAPA_ codes', () => {
    expect(toSafeChapaErrorCode(new Error('CHAPA_HTTP_401'))).toBe(
      'CHAPA_HTTP_401',
    );
    expect(toSafeChapaErrorCode(new Error('CHAPA_INIT_FAILED'))).toBe(
      'CHAPA_INIT_FAILED',
    );
  });

  it('maps everything else (incl. provider text) to CHAPA_NETWORK_ERROR', () => {
    expect(
      toSafeChapaErrorCode(new Error('ECONNRESET with provider body: {...}')),
    ).toBe('CHAPA_NETWORK_ERROR');
    expect(toSafeChapaErrorCode('string error')).toBe('CHAPA_NETWORK_ERROR');
    expect(toSafeChapaErrorCode(undefined)).toBe('CHAPA_NETWORK_ERROR');
  });
});
