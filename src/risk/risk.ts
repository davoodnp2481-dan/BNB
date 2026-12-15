import type { RiskLevel } from '../types';
import type { ProfitResult } from '../simulator/profit';
import type { FlashLoanSim } from '../simulator/flashloan';

export interface RiskInput {
  incomplete: boolean; priceOk: boolean; priceReason?: string;
  onChainMismatch: boolean; repayCapped: boolean; seizeCapped: boolean;
  profit: ProfitResult; flash: FlashLoanSim; minMarginBps: bigint; usedAssumptions: boolean; dust?: boolean; shadow?: 'allowed' | 'rejected' | 'error' | 'skipped';
}
export interface RiskResult { level: RiskLevel; score: number; reasons: string[] }

export function analyzeRisk(r: RiskInput): RiskResult {
  const reasons: string[] = []; let score = 0;
  const add = (w: number, t: string) => { score += w; reasons.push(t); };
  if (r.incomplete) add(100, 'Incomplete position data: result is not reliable');
  if (!r.priceOk) add(100, `Invalid or stale oracle price: ${r.priceReason ?? 'unknown'}`);
  if (r.dust) add(0, 'Dust position: debt is below the configured dust limit, not worth executing');
  if (r.onChainMismatch && !r.dust) add(40, 'Local calculation disagrees with Comptroller.getAccountLiquidity (possible parameter/version difference)');
  if (r.profit.status === 'unknown') add(40, `Net profit unknown, missing inputs: ${r.profit.missing.join(', ')}`);
  else {
    const net = r.profit.netProfitUsd!;
    if (net < 0n) add(40, 'Simulated net profit is negative');
    else if ((r.profit.marginBps ?? 0n) < r.minMarginBps) add(20, 'Safety margin below configured minimum');
    const gas = r.profit.gasUsd ?? 0n;
    if (r.profit.grossProfitUsd > 0n && gas * 2n > r.profit.grossProfitUsd) add(20, 'Gas cost is more than half of gross profit');
  }
  if (r.shadow === 'rejected') add(40, 'Shadow check: the protocol (liquidateBorrowAllowed) rejects this liquidation right now');
  else if (r.shadow === 'error') add(20, 'Shadow check could not be completed (call reverted or failed)');
  if (r.flash.feasible === false) add(40, 'Flash-loan liquidity insufficient at configured providers');
  else if (r.flash.feasible === null) add(20, 'Flash-loan liquidity unknown (no provider data)');
  if (r.seizeCapped) add(20, 'Repay amount limited by the borrower\'s available collateral');
  if (r.repayCapped) add(5, 'Repay amount limited by the close factor (partial liquidation)');
  if (r.usedAssumptions) add(5, 'Some cost inputs are configured assumptions, not measured values');
  add(5, 'Price changes / competing liquidators can make a real execution fail (not simulated)');
  const level: RiskLevel = score >= 100 ? 'critical' : score >= 40 ? 'high' : score >= 20 ? 'medium' : 'low';
  return { level, score, reasons };
}
