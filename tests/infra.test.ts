import { describe, it, expect } from 'vitest';
import { validatePrice } from '../src/oracle/validate';
import { validateConfig, parseDecimalToMantissa, loadConfig } from '../src/config';
import { withRetry, mapLimit, Throttle } from '../src/blockchain/rpc';
import { Db } from '../src/database/db';
import fs from 'node:fs';

const rec = (over: any = {}) => ({ vToken: '0x1', price: 5n, block: 1, readAt: 1000, status: 'ok' as const, ...over });
describe('price validation (stale / invalid data)', () => {
  it('accepts fresh price', () => expect(validatePrice(rec(), 1050, 120).ok).toBe(true));
  it('rejects stale price', () => expect(validatePrice(rec(), 1500, 120).ok).toBe(false));
  it('rejects zero, errored and missing prices', () => {
    expect(validatePrice(rec({ price: 0n }), 1001, 120).ok).toBe(false);
    expect(validatePrice(rec({ status: 'error', price: null, detail: 'revert' }), 1001, 120).ok).toBe(false);
    expect(validatePrice(undefined, 1001, 120).ok).toBe(false);
  });
});
describe('config validation', () => {
  it('default config loads', () => { const c = loadConfig(); expect(c.chainId).toBe(56); expect(c.scan.watchHealthFactor).toBe(1_050_000_000_000_000_000n); });
  it('rejects bad addresses and wrong chain', () => {
    const raw = JSON.parse(JSON.stringify(loadConfigRaw()));
    raw.venus.comptroller = '0x123'; expect(() => validateConfig(raw)).toThrow();
    const raw2 = loadConfigRaw(); raw2.chainId = 1; expect(() => validateConfig(raw2)).toThrow();
  });
  it('decimal parsing has no float error', () => { expect(parseDecimalToMantissa('0.1')).toBe(10n ** 17n); expect(() => parseDecimalToMantissa('abc')).toThrow(); });
});
function loadConfigRaw(): any { return JSON.parse(fs.readFileSync('config/default.json', 'utf8')); }

describe('error handling', () => {
  it('retries transient failures then succeeds', async () => { let n = 0; expect(await withRetry(async () => { if (++n < 3) throw new Error('timeout'); return 'ok'; }, 4, 1)).toBe('ok'); expect(n).toBe(3); });
  it('does not retry contract reverts', async () => { let n = 0; await expect(withRetry(async () => { n++; throw Object.assign(new Error('x'), { code: 'CALL_EXCEPTION' }); }, 4, 1)).rejects.toThrow(); expect(n).toBe(1); });
  it('gives up after max retries', async () => { await expect(withRetry(async () => { throw new Error('down'); }, 2, 1)).rejects.toThrow('down'); });
  it('mapLimit preserves order and limits concurrency', async () => {
    let active = 0, peak = 0;
    const r = await mapLimit([1, 2, 3, 4, 5, 6], 2, async (x) => { active++; peak = Math.max(peak, active); await new Promise((s) => setTimeout(s, 5)); active--; return x * 2; });
    expect(r).toEqual([2, 4, 6, 8, 10, 12]); expect(peak).toBeLessThanOrEqual(2);
  });
  it('throttle spaces requests', async () => { const t = new Throttle(50); const s = Date.now(); await t.wait(); await t.wait(); await t.wait(); expect(Date.now() - s).toBeGreaterThanOrEqual(30); });
});
describe('database', () => {
  it('persists accounts, dedupes, tracks checks and candidates', () => {
    const db = new Db(':memory:');
    db.addAccounts(['0xAA', '0xaa', '0xBB'], 10);
    expect(db.raw.prepare('SELECT COUNT(*) c FROM accounts').get()).toEqual({ c: 2 });
    db.markAccountChecked('0xAA', 11, 'healthy');
    expect(db.accountsToCheck(1)).toEqual(['0xbb']);
    const cand = { run_id: 'r1', account: '0xaa', collateral_vtoken: '0xc', debt_vtoken: '0xd', net_profit_usd: '5', status: 'active' };
    db.upsertCandidate(cand); db.upsertCandidate({ ...cand, net_profit_usd: '7' });
    expect(db.raw.prepare('SELECT COUNT(*) c, MAX(net_profit_usd) n FROM liquidation_candidates').get()).toEqual({ c: 1, n: '7' });
    db.resolveOldCandidates('r2');
    expect((db.raw.prepare('SELECT status s FROM liquidation_candidates').get() as any).s).toBe('resolved');
    db.setMeta('k', 'v'); expect(db.getMeta('k')).toBe('v'); db.close();
  });
});
