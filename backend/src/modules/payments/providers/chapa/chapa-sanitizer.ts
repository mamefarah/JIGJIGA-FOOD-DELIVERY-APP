/**
 * Sanitization for Chapa provider payloads before persistence or logging.
 *
 * Rules:
 * - Persist only allowlisted, non-sensitive fields (verification evidence).
 * - Drop customer PII (email, names, phone), URLs, customization blobs,
 *   and anything not explicitly allowlisted.
 * - Convert HTTP/transport failures into safe internal error codes —
 *   provider response bodies must never reach logs, the database, or clients.
 */

const MAX_MESSAGE_LEN = 200;

/** Top-level Chapa response fields safe to persist as evidence. */
const TOP_LEVEL_ALLOWLIST = ['status', 'message'] as const;

/** Fields of the `data` object safe to persist as evidence. */
const DATA_ALLOWLIST = [
  'status',
  'tx_ref',
  'reference',
  'ref_id',
  'amount',
  'currency',
  'charge',
  'mode',
  'method',
  'type',
  'created_at',
  'updated_at',
  'refund_ref',
] as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickAllowed(
  source: Record<string, unknown>,
  allowed: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of allowed) {
    const value = source[key];
    if (value === undefined) continue;
    if (typeof value === 'string') {
      out[key] = value.slice(0, MAX_MESSAGE_LEN);
    } else if (
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      value === null
    ) {
      out[key] = value;
    }
    // objects/arrays inside allowlisted keys are dropped — evidence fields
    // are scalars; nested structures may carry provider internals.
  }
  return out;
}

/**
 * Reduce a raw Chapa API response to allowlisted evidence fields.
 * Never returns customer PII, checkout URLs, or unrecognised content.
 */
export function sanitizeChapaResponse(res: unknown): Record<string, unknown> {
  if (!isObject(res)) return { sanitized: true };

  const out = pickAllowed(res, TOP_LEVEL_ALLOWLIST);
  if (isObject(res.data)) {
    out.data = pickAllowed(res.data, DATA_ALLOWLIST);
  }
  out.sanitized = true;
  return out;
}

/**
 * Map a transport/HTTP failure to a safe internal error code.
 * The provider response body is intentionally discarded.
 */
export function toSafeChapaErrorCode(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      return 'CHAPA_TIMEOUT';
    }
    // Errors we threw ourselves already carry a safe code.
    if (err.message.startsWith('CHAPA_')) return err.message;
  }
  return 'CHAPA_NETWORK_ERROR';
}
