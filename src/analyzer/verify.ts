import { BPS } from './math';

export interface Verification {
  status: 'match' | 'mismatch';
  localShortfallUsd: bigint;   // max(0, debt - weighted collateral) computed by this tool
  onChainShortfallUsd: bigint; // Comptroller.getAccountLiquidity(...).shortfall at the same block
  diffBps: bigint;             // |local - onChain| relative to debt, in basis points
}

/**
 * Automatic cross-check of the tool's own math against the protocol.
 * Match if the absolute difference is below ~1 cent (integer rounding / accrued interest on tiny positions),
 * or if both sides agree there is a shortfall and the difference is within toleranceBps of the debt.
 */
export function verifyShortfall(debtUsd: bigint, weightedCollateralUsd: bigint, onChainShortfallUsd: bigint, toleranceBps = 50n, absToleranceUsd = 10n ** 16n): Verification {
  if (debtUsd < 0n || weightedCollateralUsd < 0n || onChainShortfallUsd < 0n) throw new Error('invalid negative input');
  const local = debtUsd > weightedCollateralUsd ? debtUsd - weightedCollateralUsd : 0n;
  const diff = local > onChainShortfallUsd ? local - onChainShortfallUsd : onChainShortfallUsd - local;
  const base = debtUsd === 0n ? 1n : debtUsd;
  const diffBps = (diff * BPS) / base;
  const sameSide = (local > 0n) === (onChainShortfallUsd > 0n);
  const ok = diff <= absToleranceUsd || (sameSide && diffBps <= toleranceBps);
  return { status: ok ? 'match' : 'mismatch', localShortfallUsd: local, onChainShortfallUsd, diffBps };
}
