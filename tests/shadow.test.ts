import { describe, it, expect } from 'vitest';
import { interpretShadow } from '../src/simulator/shadow';
import { analyzeRisk } from '../src/risk/risk';
import { calculateProfit } from '../src/simulator/profit';

const E18 = 10n ** 18n;
const profit = calculateProfit({ repayValueUsd: 1000n * E18, seizeValueUsd: 1080n * E18, sameAsset: false, flashFeeBps: 9n, swapFeeBps: 25n, slippageBps: 30n, gasUnits: 1_500_000n, gasPriceWei: 3n * 10n ** 9n, nativePriceUsd: 600n * E18 });
const flash = { feasible: true, provider: 'P', feeBps: 5n, feeAssumed: false, reasons: [] };
const mk = (shadow: any) => analyzeRisk({ incomplete: false, priceOk: true, onChainMismatch: false, repayCapped: false, seizeCapped: false, profit, flash, minMarginBps: 20n, usedAssumptions: false, shadow });
describe('shadow mode', () => {
  it('code 0 means allowed, other codes rejected, null means error', () => { expect(interpretShadow(0n)).toBe('allowed'); expect(interpretShadow(4n)).toBe('rejected'); expect(interpretShadow(null)).toBe('error'); });
  it('rejection raises risk to high', () => expect(mk('rejected').level).toBe('high'));
  it('allowed keeps low risk', () => expect(mk('allowed').level).toBe('low'));
  it('failed shadow check is at least medium', () => expect(['medium', 'high', 'critical']).toContain(mk('error').level));
});
