export type ShadowStatus = 'allowed' | 'rejected' | 'error' | 'skipped';
export interface ShadowResult { status: ShadowStatus; code: string | null; liquidator: string | null; block: number; detail?: string }

/** Comptroller.liquidateBorrowAllowed returns 0 when the protocol permits the liquidation, any other value is a rejection code. */
export function interpretShadow(code: bigint | null): 'allowed' | 'rejected' | 'error' {
  if (code === null) return 'error';
  return code === 0n ? 'allowed' : 'rejected';
}
