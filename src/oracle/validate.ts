export interface PriceRecord { vToken: string; price: bigint | null; block: number; readAt: number; status: 'ok' | 'invalid' | 'error'; detail?: string }
/** Pure check: a price may only be used if it was read successfully, is > 0 and is not older than maxAgeSec. */
export function validatePrice(rec: PriceRecord | undefined, nowSec: number, maxAgeSec: number): { ok: boolean; reason?: string } {
  if (!rec) return { ok: false, reason: 'price missing' };
  if (rec.status !== 'ok' || rec.price === null) return { ok: false, reason: rec.detail ?? `price status ${rec.status}` };
  if (rec.price <= 0n) return { ok: false, reason: 'price is zero (oracle invalid/stale for this asset)' };
  if (nowSec - rec.readAt > maxAgeSec) return { ok: false, reason: `price older than ${maxAgeSec}s` };
  return { ok: true };
}
