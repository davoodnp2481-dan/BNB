import { describe, it, expect } from 'vitest';
import { verifyShortfall } from '../src/analyzer/verify';
const E18 = 10n ** 18n;
describe('automatic on-chain verification', () => {
  it('match when local and Comptroller shortfall agree', () => expect(verifyShortfall(250n * E18, 240n * E18, 10n * E18).status).toBe('match'));
  it('match within 0.5% of debt', () => expect(verifyShortfall(1000n * E18, 900n * E18, 102n * E18).status).toBe('match'));
  it('mismatch when difference exceeds tolerance', () => { const v = verifyShortfall(1000n * E18, 900n * E18, 200n * E18); expect(v.status).toBe('mismatch'); expect(v.diffBps).toBe(1000n); });
  it('mismatch when only one side reports a shortfall', () => expect(verifyShortfall(100n * E18, 120n * E18, 5n * E18).status).toBe('mismatch'));
  it('dust position: sub-cent difference is a match (rounding), even when bps is large', () => expect(verifyShortfall(12n * 10n ** 15n, 12n * 10n ** 15n, 3n * 10n ** 14n).status).toBe('match'));
  it('rejects negative input', () => expect(() => verifyShortfall(-1n, 0n, 0n)).toThrow());
});
