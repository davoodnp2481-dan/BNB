import { describe, it, expect } from 'vitest';
import { calculateProfit } from '../src/simulator/profit';
import { simulateFlashLoan } from '../src/simulator/flashloan';
import { analyzeRisk } from '../src/risk/risk';

const E18 = 10n ** 18n;
const base = { repayValueUsd: 1000n * E18, seizeValueUsd: 1080n * E18, sameAsset: false, flashFeeBps: 9n, swapFeeBps: 25n, slippageBps: 30n, gasUnits: 1_500_000n, gasPriceWei: 3n * 10n ** 9n, nativePriceUsd: 600n * E18 };

describe('profit calculation', () => {
  it('gross, every cost and net are exact', () => {
    const r = calculateProfit(base);
    expect(r.status).toBe('computed');
    expect(r.grossProfitUsd).toBe(80n * E18);
    expect(r.flashFeeUsd).toBe(9n * 10n ** 17n);                 // 1000 * 0.09%
    expect(r.swapFeeUsd).toBe(2_700_000_000_000_000_000n);       // 1080 * 0.25%
    expect(r.slippageUsd).toBe(3_240_000_000_000_000_000n);      // 1080 * 0.30%
    expect(r.gasUsd).toBe(2_700_000_000_000_000_000n);           // 1.5M * 3 gwei = 0.0045 BNB * 600
    expect(r.netProfitUsd).toBe(80n * E18 - r.totalCostUsd!);
    expect(r.marginBps).toBe(((r.netProfitUsd as bigint) * 10_000n) / (1000n * E18));
  });
  it('Venus Liquidator treasury share is a cost; unknown share -> unknown profit', () => {
    const noT = calculateProfit(base);
    const withT = calculateProfit({ ...base, treasuryShareUsd: 50n * E18 });
    expect(withT.treasuryShareUsd).toBe(50n * E18);
    expect(withT.netProfitUsd).toBe(noT.netProfitUsd! - 50n * E18);
    const unk = calculateProfit({ ...base, treasuryShareUsd: null });
    expect(unk.status).toBe('unknown'); expect(unk.missing).toContain('treasuryShare');
  });
  it('same-asset liquidation has no swap fee or slippage', () => {
    const r = calculateProfit({ ...base, sameAsset: true, swapFeeBps: null, slippageBps: null });
    expect(r.status).toBe('computed'); expect(r.swapFeeUsd).toBe(0n);
  });
  it('missing data -> unknown, never a definite profit', () => {
    const r = calculateProfit({ ...base, gasPriceWei: null });
    expect(r.status).toBe('unknown'); expect(r.netProfitUsd).toBeNull(); expect(r.missing).toContain('gasPriceWei');
  });
  it('can be negative', () => expect(calculateProfit({ ...base, seizeValueUsd: 1001n * E18 }).netProfitUsd! < 0n).toBe(true));
});
describe('flash loan simulation', () => {
  const p = [{ name: 'P1', token: '0xAbC', availableLiquidity: 500n, feeBps: 5n }];
  it('unknown without provider data (fee flagged as assumed)', () => { const r = simulateFlashLoan(100n, '0xdef', p, 9n); expect(r.feasible).toBeNull(); expect(r.feeAssumed).toBe(true); });
  it('feasible when liquidity suffices', () => expect(simulateFlashLoan(100n, '0xabc', p, 9n)).toMatchObject({ feasible: true, provider: 'P1', feeBps: 5n }));
  it('infeasible when liquidity is insufficient', () => expect(simulateFlashLoan(900n, '0xabc', p, 9n).feasible).toBe(false));
  it('rejects negative amounts', () => expect(() => simulateFlashLoan(-1n, '0xabc', p, 9n)).toThrow());
});
describe('risk analysis', () => {
  const okFlash = { feasible: true, provider: 'P1', feeBps: 5n, feeAssumed: false, reasons: [] };
  const mk = (over: any = {}) => ({ incomplete: false, priceOk: true, onChainMismatch: false, repayCapped: false, seizeCapped: false, profit: calculateProfit(base), flash: okFlash, minMarginBps: 20n, usedAssumptions: false, ...over });
  it('healthy candidate is low risk with reasons listed', () => { const r = analyzeRisk(mk()); expect(r.level).toBe('low'); expect(r.reasons.length).toBeGreaterThan(0); });
  it('stale/invalid price is critical', () => expect(analyzeRisk(mk({ priceOk: false, priceReason: 'older than 120s' })).level).toBe('critical'));
  it('unknown profit is high risk', () => expect(analyzeRisk(mk({ profit: calculateProfit({ ...base, gasUnits: null }) })).level).toBe('high'));
  it('negative net profit is high risk', () => expect(analyzeRisk(mk({ profit: calculateProfit({ ...base, seizeValueUsd: 1001n * E18 }) })).level).toBe('high'));
  it('unknown flash-loan liquidity is at least medium', () => expect(['medium', 'high', 'critical']).toContain(analyzeRisk(mk({ flash: { ...okFlash, feasible: null } })).level));
});
