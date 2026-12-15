import type { AccountEvaluation, AssetPosition } from '../types';

/** All money math is integer BigInt. USD values are scaled by 1e18. Venus mantissas are scaled by 1e18. */
export const MANTISSA = 10n ** 18n;
export const BPS = 10_000n;

function nonNeg(...vals: bigint[]): void {
  for (const v of vals) if (typeof v !== 'bigint' || v < 0n) throw new Error(`invalid (negative or non-bigint) value: ${String(v)}`);
}
export function mulDiv(a: bigint, b: bigint, d: bigint): bigint {
  if (d === 0n) throw new Error('division by zero');
  nonNeg(a, b);
  return (a * b) / d;
}
/** vToken amount -> underlying amount (Compound/Venus: vTokens * exchangeRate / 1e18). */
export const vTokensToUnderlying = (vBal: bigint, exRate: bigint): bigint => mulDiv(vBal, exRate, MANTISSA);
/** underlying amount * oracle price (1e(36-decimals)) / 1e18 -> USD 1e18. */
export const usdValue = (amount: bigint, price: bigint): bigint => mulDiv(amount, price, MANTISSA);
export const applyBps = (v: bigint, bps: bigint): bigint => mulDiv(v, bps, BPS);
export const applyMantissa = (v: bigint, m: bigint): bigint => mulDiv(v, m, MANTISSA);

/** Max repay allowed per liquidation call = borrowBalance * closeFactor. */
export const computeMaxRepay = (borrowBalance: bigint, closeFactor: bigint): bigint => applyMantissa(borrowBalance, closeFactor);

/** If the borrower holds fewer collateral vTokens than the seize amount, scale the repay down proportionally. */
export function capRepayBySeizable(repay: bigint, seizeTokens: bigint, collateralVTokenBalance: bigint): { repay: bigint; capped: boolean } {
  nonNeg(repay, seizeTokens, collateralVTokenBalance);
  if (seizeTokens <= collateralVTokenBalance) return { repay, capped: false };
  if (seizeTokens === 0n) return { repay, capped: false };
  return { repay: (repay * collateralVTokenBalance) / seizeTokens, capped: true };
}
/** Venus VToken keeps protocolSeizeShare of the seized vTokens in reserves; the liquidator receives the rest. */
export function liquidatorSeizeTokens(seizeTokens: bigint, protocolSeizeShare: bigint): bigint {
  nonNeg(seizeTokens, protocolSeizeShare);
  return seizeTokens - applyMantissa(seizeTokens, protocolSeizeShare);
}
/** healthFactor (1e18) = sum(collateral*CF) / debt. null when there is no debt. */
export function healthFactor(weightedCollateralUsd: bigint, debtUsd: bigint): bigint | null {
  nonNeg(weightedCollateralUsd, debtUsd);
  return debtUsd === 0n ? null : (weightedCollateralUsd * MANTISSA) / debtUsd;
}
export const isLiquidatable = (weightedCollateralUsd: bigint, debtUsd: bigint): boolean => debtUsd > weightedCollateralUsd;

export function evaluateAccount(account: string, positions: AssetPosition[], collateralFactors: Map<string, bigint>): AccountEvaluation {
  let collateralUsd = 0n, weighted = 0n, debtUsd = 0n;
  let incomplete = false; let reason: string | null = null;
  for (const p of positions) {
    nonNeg(p.vTokenBalance, p.borrowBalance, p.exchangeRate);
    if (p.vTokenBalance === 0n && p.borrowBalance === 0n) continue;
    if (p.price === null || p.price <= 0n) { incomplete = true; reason = `missing/invalid price for ${p.vToken}`; continue; }
    const cf = collateralFactors.get(p.vToken.toLowerCase());
    if (cf === undefined) { incomplete = true; reason = `unknown market ${p.vToken}`; continue; }
    if (p.vTokenBalance > 0n) {
      const v = usdValue(vTokensToUnderlying(p.vTokenBalance, p.exchangeRate), p.price);
      collateralUsd += v; weighted += applyMantissa(v, cf);
    }
    if (p.borrowBalance > 0n) debtUsd += usdValue(p.borrowBalance, p.price);
  }
  const hf = healthFactor(weighted, debtUsd);
  return { account, collateralUsd, weightedCollateralUsd: weighted, debtUsd, healthFactor: hf, liquidatable: !incomplete && isLiquidatable(weighted, debtUsd), incomplete, incompleteReason: reason };
}
export function formatUsd(v: bigint, digits = 2): string {
  const neg = v < 0n; const a = neg ? -v : v;
  const scale = 10n ** BigInt(18 - digits);
  const r = (a + scale / 2n) / scale;
  const s = r.toString().padStart(digits + 1, '0');
  return `${neg ? '-' : ''}${s.slice(0, -digits)}.${s.slice(-digits)}`;
}
