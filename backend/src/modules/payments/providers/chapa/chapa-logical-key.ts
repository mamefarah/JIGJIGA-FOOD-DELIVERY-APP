import { createHash } from 'crypto';
import { ChapaWebhookPayload } from './chapa.types';

/**
 * Logical idempotency key for a webhook delivery.
 *
 * Two deliveries that mean the same thing must map to the same key even when
 * their raw bodies differ (JSON key ordering, whitespace, added metadata).
 *
 * Preference order:
 * 1. A provider-supplied event id (`event_id` or `id`), namespaced by provider.
 * 2. A SHA-256 digest over the normalized semantic fields:
 *    provider | event type | tx_ref | provider reference | normalized status.
 *
 * The raw payload hash is retained separately on the event as forensic
 * evidence — it is no longer the sole idempotency key.
 */
export function deriveLogicalEventKey(payload: ChapaWebhookPayload): string {
  const providerEventId = firstString(payload.event_id, payload.id);
  if (providerEventId) return `evt:${providerEventId}`;

  const parts = [
    'chapa',
    normalize(payload.event) ?? 'payment',
    normalize(payload.tx_ref) ?? '',
    normalize(payload.reference) ?? '',
    normalize(payload.status) ?? '',
  ];
  return createHash('sha256').update(parts.join('|')).digest('hex');
}

function firstString(...values: unknown[]): string | undefined {
  for (const v of values) {
    if (typeof v === 'string' && v.trim() !== '') return v.trim();
  }
  return undefined;
}

function normalize(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().toLowerCase();
  return trimmed === '' ? undefined : trimmed;
}
