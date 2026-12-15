export interface FlashProvider { name: string; token: string; availableLiquidity: bigint; feeBps: bigint }
export interface FlashLoanSim {
  feasible: boolean | null; // null = unknown (no provider data)
  provider: string | null; feeBps: bigint; feeAssumed: boolean; reasons: string[];
}
/**
 * Hypothetical flash-loan feasibility. NOTHING is borrowed: this only compares the needed amount with the
 * liquidity configured/read for known providers. With no provider data the result is "unknown" and the
 * fee is an explicitly flagged assumption.
 */
export function simulateFlashLoan(amount: bigint, token: string | null, providers: FlashProvider[], assumedFeeBps: bigint): FlashLoanSim {
  if (amount < 0n) throw new Error('invalid flash loan amount');
  if (token === null) return { feasible: null, provider: null, feeBps: assumedFeeBps, feeAssumed: true, reasons: ['native BNB repayment: no ERC-20 flash-loan provider applies, wrap to WBNB'] };
  const candidates = providers.filter((p) => p.token.toLowerCase() === token.toLowerCase());
  if (candidates.length === 0) return { feasible: null, provider: null, feeBps: assumedFeeBps, feeAssumed: true, reasons: ['no flash-loan provider configured for this token: feasibility unknown, fee assumed'] };
  const ok = candidates.filter((p) => p.availableLiquidity >= amount).sort((a, b) => (a.feeBps < b.feeBps ? -1 : 1));
  if (ok.length === 0) return { feasible: false, provider: null, feeBps: assumedFeeBps, feeAssumed: true, reasons: ['configured providers have insufficient liquidity'] };
  return { feasible: true, provider: ok[0].name, feeBps: ok[0].feeBps, feeAssumed: false, reasons: [] };
}
