import { describe, it, expect } from 'vitest';
import { applyBps, capRepayBySeizable, computeMaxRepay, evaluateAccount, formatUsd, healthFactor, isLiquidatable, liquidatorSeizeTokens, usdValue, vTokensToUnderlying } from '../src/analyzer/math';

const E18 = 10n ** 18n;
// Hand-computed reference (Compound/Venus formulas): 50 vTokens (8 dec) * exchangeRate 2e26 / 1e18 = 1e18 underlying (1 token)
const VBAL = 5_000_000_000n, EXR = 2n * 10n ** 26n, PRICE_300 = 300n * E18, PRICE_1 = E18;
const CF = new Map([['0xcoll', 8n * 10n ** 17n], ['0xdebt', 75n * 10n ** 16n]]);

describe('collateral and debt value', () => {
  it('converts vTokens to underlying with the exchange rate', () => expect(vTokensToUnderlying(VBAL, EXR)).toBe(E18));
  it('values collateral with the oracle price (USD 1e18)', () => expect(usdValue(E18, PRICE_300)).toBe(300n * E18));
  it('values debt', () => expect(usdValue(250n * E18, PRICE_1)).toBe(250n * E18));
});
describe('liquidation condition', () => {
  const pos = (borrow: bigint) => [
    { vToken: '0xCOLL', vTokenBalance: VBAL, borrowBalance: 0n, exchangeRate: EXR, price: PRICE_300 },
    { vToken: '0xDEBT', vTokenBalance: 0n, borrowBalance: borrow, exchangeRate: EXR, price: PRICE_1 },
  ];
  it('detects shortfall: debt 250 > 300*0.8=240', () => {
    const ev = evaluateAccount('0xa', pos(250n * E18), CF);
    expect(ev.collateralUsd).toBe(300n * E18); expect(ev.weightedCollateralUsd).toBe(240n * E18); expect(ev.debtUsd).toBe(250n * E18);
    expect(ev.liquidatable).toBe(true); expect(ev.healthFactor).toBe(960_000_000_000_000_000n);
  });
  it('healthy when debt <= weighted collateral (boundary is not liquidatable)', () => {
    expect(evaluateAccount('0xa', pos(240n * E18), CF).liquidatable).toBe(false);
    expect(isLiquidatable(240n * E18, 240n * E18)).toBe(false);
  });
  it('uses per-asset collateral factors, not one fixed threshold', () => {
    const cf2 = new Map(CF); cf2.set('0xcoll', 5n * 10n ** 17n);
    expect(evaluateAccount('0xa', pos(160n * E18), cf2).liquidatable).toBe(true);
  });
  it('no debt -> health factor null', () => expect(healthFactor(100n, 0n)).toBeNull());
});
describe('liquidation amounts', () => {
  it('close factor 50% of borrow', () => expect(computeMaxRepay(250n * E18, 5n * 10n ** 17n)).toBe(125n * E18));
  it('caps repay when collateral is insufficient (proportional)', () => expect(capRepayBySeizable(100n, 200n, 50n)).toEqual({ repay: 25n, capped: true }));
  it('does not cap when collateral suffices', () => expect(capRepayBySeizable(100n, 40n, 50n)).toEqual({ repay: 100n, capped: false }));
  it('liquidation reward: liquidator keeps seize minus protocol share (2.8%)', () => expect(liquidatorSeizeTokens(1_000_000n, 28n * 10n ** 15n)).toBe(972_000n));
});
describe('invalid data', () => {
  it('rejects negative values', () => expect(() => usdValue(-1n, 1n)).toThrow());
  it('rejects negative input in health factor', () => expect(() => healthFactor(-1n, 1n)).toThrow());
  it('marks account incomplete when a price is missing (never reports liquidatable)', () => {
    const ev = evaluateAccount('0xa', [{ vToken: '0xDEBT', vTokenBalance: 0n, borrowBalance: 5n * E18, exchangeRate: EXR, price: null }], CF);
    expect(ev.incomplete).toBe(true); expect(ev.liquidatable).toBe(false);
  });
  it('marks account incomplete for unknown market', () => {
    expect(evaluateAccount('0xa', [{ vToken: '0xNEW', vTokenBalance: 1n, borrowBalance: 0n, exchangeRate: EXR, price: PRICE_1 }], CF).incomplete).toBe(true);
  });
  it('bps and USD formatting are exact', () => { expect(applyBps(10_000n * E18, 9n)).toBe(9n * E18); expect(formatUsd(1234_567_000_000_000_000_000n)).toBe('1234.57'); expect(formatUsd(-5n * 10n ** 17n)).toBe('-0.50'); });
});
