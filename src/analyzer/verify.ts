import { BPS } from './math';

export interface Verification {
  status: 'match' | 'mismatch';
  localShortfallUsd: bigint;   // max(0, debt - weighted collateral) computed by this tool
  onChainShortfallUsd: bigint; // Comptroller.getAccountLiquidity(...).shortfall at the same block
  diffBps: bigint;             // |local - onChain| relative to debt, in basis points
}

/** Automatic cross-check of the tool's own math against the protocol. Tolerance default: 0.5% of the debt. */
export function verifyShortfall(debtUsd: bigint, weightedCollateralUsd: bigint, onChainShortfallUsd: bigint, toleranceBps = 50n): Verification {
  if (debtUsd < 0n || weightedCollateralUsd < 0n || onChainShortfallUsd < 0n) throw new Error('invalid negative input');
  const local = debtUsd > weightedCollateralUsd ? debtUsd - weightedCollateralUsd : 0n;
  const diff = local > onChainShortfallUsd ? local - onChainShortfallUsd : onChainShortfallUsd - local;
  const base = debtUsd === 0n ? 1n : debtUsd;
  const diffBps = (diff * BPS) / base;
  const sameSide = (local > 0n) === (onChainShortfallUsd > 0n);
  return { status: sameSide && diffBps <= toleranceBps ? 'match' : 'mismatch', localShortfallUsd: local, onChainShortfallUsd, diffBps };
}
