import { describe, it, expect } from 'vitest';
import { Db } from '../src/database/db';

describe('account scheduling priority', () => {
  it('risky first, then never-checked, then due healthy; skips recent healthy and rarely-due no-debt', () => {
    const db = new Db(':memory:');
    const now = 1_000_000;
    db.addAccounts(['0x1', '0x2', '0x3', '0x4', '0x5'], 1);
    const set = db.raw.prepare('UPDATE accounts SET last_status=?, last_checked_at=? WHERE address=?');
    set.run('watch', now - 10, '0x1');
    set.run('healthy', now - 100, '0x2');   // checked recently -> excluded
    set.run('healthy', now - 4000, '0x3');  // due
    set.run('nodebt', now - 4000, '0x4');   // not due (24h window)
    // 0x5 never checked
    expect(db.accountsToCheck(10, now)).toEqual(['0x1', '0x5', '0x3']);
    expect(db.accountsToCheck(1, now)).toEqual(['0x1']);
    db.close();
  });
});
