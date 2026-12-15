import { applyBps, usdValue, BPS } from '../analyzer/math';

export interface ProfitInput {
  repayValueUsd: bigint;      // debt repaid (USD 1e18)
  seizeValueUsd: bigint;      // collateral actually received by the liquidator (USD 1e18)
  sameAsset: boolean;         // collateral underlying == debt underlying -> no swap needed
  flashFeeBps: bigint | null; swapFeeBps: bigint | null; slippageBps: bigint | null;
  gasUnits: bigint | null; gasPriceWei: bigint | null; nativePriceUsd: bigint | null; // nativePriceUsd = USD(1e18) per 1 BNB
  treasuryShareUsd?: bigint | null; // Venus Liquidator contract keeps part of the seized collateral; null = could not be read
  otherCostsUsd?: bigint;
  assumptions?: string[];
}
export interface ProfitResult {
  status: 'computed' | 'unknown'; missing: string[]; assumptions: string[];
  grossProfitUsd: bigint; treasuryShareUsd: bigint | null; flashFeeUsd: bigint | null; swapFeeUsd: bigint | null; slippageUsd: bigint | null; gasUsd: bigint | null; otherCostsUsd: bigint;
  totalCostUsd: bigint | null; netProfitUsd: bigint | null; marginBps: bigint | null;
}

export function calculateProfit(i: ProfitInput): ProfitResult {
  const missing: string[] = [];
  if (i.flashFeeBps === null) missing.push('flashFeeBps');
  if (!i.sameAsset && i.swapFeeBps === null) missing.push('swapFeeBps');
  if (!i.sameAsset && i.slippageBps === null) missing.push('slippageBps');
  if (i.treasuryShareUsd === null) missing.push('treasuryShare');
  if (i.gasUnits === null) missing.push('gasUnits');
  if (i.gasPriceWei === null) missing.push('gasPriceWei');
  if (i.nativePriceUsd === null) missing.push('nativePriceUsd');
  const gross = i.seizeValueUsd - i.repayValueUsd; // may be negative
  const other = i.otherCostsUsd ?? 0n;
  const base = { missing, assumptions: i.assumptions ?? [], grossProfitUsd: gross, otherCostsUsd: other };
  if (missing.length > 0) {
    return { ...base, status: 'unknown', treasuryShareUsd: null, flashFeeUsd: null, swapFeeUsd: null, slippageUsd: null, gasUsd: null, totalCostUsd: null, netProfitUsd: null, marginBps: null };
  }
  const flash = applyBps(i.repayValueUsd, i.flashFeeBps!);
  const swap = i.sameAsset ? 0n : applyBps(i.seizeValueUsd, i.swapFeeBps!);
  const slip = i.sameAsset ? 0n : applyBps(i.seizeValueUsd, i.slippageBps!);
  const gasWei = i.gasUnits! * i.gasPriceWei!;
  const gas = usdValue(gasWei, i.nativePriceUsd!);
  const treasury = i.treasuryShareUsd ?? 0n;
  const total = flash + swap + slip + gas + other + treasury;
  const net = gross - total;
  const margin = i.repayValueUsd === 0n ? null : (net * BPS) / i.repayValueUsd;
  return { ...base, status: 'computed', treasuryShareUsd: treasury, flashFeeUsd: flash, swapFeeUsd: swap, slippageUsd: slip, gasUsd: gas, totalCostUsd: total, netProfitUsd: net, marginBps: margin };
}
