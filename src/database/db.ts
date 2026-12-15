import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS accounts (address TEXT PRIMARY KEY, first_seen_block INTEGER, last_seen_block INTEGER, last_checked_block INTEGER, last_checked_at INTEGER, last_status TEXT);
CREATE TABLE IF NOT EXISTS markets (vtoken TEXT PRIMARY KEY, symbol TEXT, underlying TEXT, underlying_symbol TEXT, decimals INTEGER, collateral_factor TEXT, updated_at INTEGER);
CREATE TABLE IF NOT EXISTS collateral_positions (account TEXT, vtoken TEXT, vtoken_balance TEXT, exchange_rate TEXT, value_usd TEXT, block INTEGER, updated_at INTEGER, PRIMARY KEY (account, vtoken));
CREATE TABLE IF NOT EXISTS debt_positions (account TEXT, vtoken TEXT, borrow_balance TEXT, value_usd TEXT, block INTEGER, updated_at INTEGER, PRIMARY KEY (account, vtoken));
CREATE TABLE IF NOT EXISTS prices (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT, vtoken TEXT, price TEXT, block INTEGER, read_at INTEGER, status TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS liquidation_candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT, account TEXT, collateral_vtoken TEXT, debt_vtoken TEXT, collateral_symbol TEXT, debt_symbol TEXT,
  collateral_usd TEXT, debt_usd TEXT, health_factor TEXT, repay_amount TEXT, repay_usd TEXT, seize_usd TEXT, gross_profit_usd TEXT, est_cost_usd TEXT, net_profit_usd TEXT,
  risk_level TEXT, risk_reasons TEXT, status TEXT, block INTEGER, checked_at INTEGER, UNIQUE (account, debt_vtoken, collateral_vtoken));
CREATE TABLE IF NOT EXISTS simulation_results (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT, account TEXT, status TEXT, details TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS historical_snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT, block INTEGER, accounts_checked INTEGER, liquidatable INTEGER, candidates INTEGER, total_debt_usd TEXT, total_collateral_usd TEXT, gross_profit_usd TEXT, est_cost_usd TEXT, net_profit_usd TEXT, duration_ms INTEGER, created_at INTEGER);
CREATE TABLE IF NOT EXISTS system_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, run_id TEXT, level TEXT, engine TEXT, message TEXT);
CREATE TABLE IF NOT EXISTS engine_status (engine TEXT PRIMARY KEY, status TEXT, detail TEXT, updated_at INTEGER);
CREATE INDEX IF NOT EXISTS idx_accounts_checked ON accounts (last_checked_at);
CREATE INDEX IF NOT EXISTS idx_candidates_status ON liquidation_candidates (status);
`;

export class Db {
  readonly raw: Database.Database;
  constructor(file: string) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    this.raw = new Database(file);
    this.raw.pragma('journal_mode = DELETE'); // single file: easy to persist between workflow runs
    this.raw.exec(SCHEMA);
  }
  close(): void { this.raw.close(); }
  getMeta(key: string): string | null {
    const r = this.raw.prepare('SELECT value FROM meta WHERE key=?').get(key) as { value: string } | undefined;
    return r?.value ?? null;
  }
  setMeta(key: string, value: string): void { this.raw.prepare('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value); }
  log(runId: string, level: 'info' | 'warn' | 'error', engine: string, message: string): void {
    this.raw.prepare('INSERT INTO system_logs(ts,run_id,level,engine,message) VALUES(?,?,?,?,?)').run(Math.floor(Date.now() / 1000), runId, level, engine, message.slice(0, 2000));
  }
  setEngine(engine: string, status: 'ok' | 'degraded' | 'error' | 'idle', detail: string): void {
    this.raw.prepare('INSERT INTO engine_status(engine,status,detail,updated_at) VALUES(?,?,?,?) ON CONFLICT(engine) DO UPDATE SET status=excluded.status, detail=excluded.detail, updated_at=excluded.updated_at')
      .run(engine, status, detail.slice(0, 500), Math.floor(Date.now() / 1000));
  }
  upsertMarket(m: { vtoken: string; symbol: string; underlying: string | null; underlyingSymbol: string; decimals: number; collateralFactor: bigint }): void {
    this.raw.prepare('INSERT INTO markets VALUES(?,?,?,?,?,?,?) ON CONFLICT(vtoken) DO UPDATE SET symbol=excluded.symbol, underlying=excluded.underlying, underlying_symbol=excluded.underlying_symbol, decimals=excluded.decimals, collateral_factor=excluded.collateral_factor, updated_at=excluded.updated_at')
      .run(m.vtoken, m.symbol, m.underlying, m.underlyingSymbol, m.decimals, m.collateralFactor.toString(), Math.floor(Date.now() / 1000));
  }
  addAccounts(addresses: Iterable<string>, block: number): number {
    const st = this.raw.prepare('INSERT INTO accounts(address,first_seen_block,last_seen_block) VALUES(?,?,?) ON CONFLICT(address) DO UPDATE SET last_seen_block=max(last_seen_block, excluded.last_seen_block)');
    let n = 0;
    const tx = this.raw.transaction((list: string[]) => { for (const a of list) { st.run(a.toLowerCase(), block, block); n++; } });
    tx([...new Set([...addresses].map((a) => a.toLowerCase()))]);
    return n;
  }
  /** Priority scheduling: risky accounts first, never-checked next, then due healthy accounts; no-debt accounts rarely. */
  accountsToCheck(limit: number, nowSec = Math.floor(Date.now() / 1000)): string[] {
    const rows = this.raw.prepare(`
      SELECT address FROM accounts
      WHERE last_checked_at IS NULL
         OR last_status IN ('liquidatable','watch')
         OR (last_status IN ('incomplete','error') AND last_checked_at < @now - 600)
         OR (last_status = 'healthy' AND last_checked_at < @now - 1800)
         OR (last_status = 'nodebt' AND last_checked_at < @now - 86400)
      ORDER BY CASE WHEN last_status IN ('liquidatable','watch') THEN 0 WHEN last_checked_at IS NULL THEN 1 ELSE 2 END,
               COALESCE(last_checked_at,0) ASC
      LIMIT @limit`).all({ now: nowSec, limit }) as { address: string }[];
    return rows.map((r) => r.address);
  }
  markAccountChecked(address: string, block: number, status: string): void {
    this.raw.prepare('UPDATE accounts SET last_checked_block=?, last_checked_at=?, last_status=? WHERE address=?').run(block, Math.floor(Date.now() / 1000), status, address.toLowerCase());
  }
  replacePositions(account: string, block: number, collateral: { vtoken: string; vTokenBalance: bigint; exchangeRate: bigint; valueUsd: bigint }[], debts: { vtoken: string; borrowBalance: bigint; valueUsd: bigint }[]): void {
    const now = Math.floor(Date.now() / 1000); const a = account.toLowerCase();
    this.raw.transaction(() => {
      this.raw.prepare('DELETE FROM collateral_positions WHERE account=?').run(a);
      this.raw.prepare('DELETE FROM debt_positions WHERE account=?').run(a);
      for (const c of collateral) this.raw.prepare('INSERT INTO collateral_positions VALUES(?,?,?,?,?,?,?)').run(a, c.vtoken.toLowerCase(), c.vTokenBalance.toString(), c.exchangeRate.toString(), c.valueUsd.toString(), block, now);
      for (const d of debts) this.raw.prepare('INSERT INTO debt_positions VALUES(?,?,?,?,?,?)').run(a, d.vtoken.toLowerCase(), d.borrowBalance.toString(), d.valueUsd.toString(), block, now);
    })();
  }
  insertPrice(runId: string, p: { vToken: string; price: bigint | null; block: number; readAt: number; status: string; detail?: string }): void {
    this.raw.prepare('INSERT INTO prices(run_id,vtoken,price,block,read_at,status,detail) VALUES(?,?,?,?,?,?,?)').run(runId, p.vToken.toLowerCase(), p.price?.toString() ?? null, p.block, p.readAt, p.status, p.detail ?? null);
  }
  upsertCandidate(c: Record<string, string | number | null>): void {
    const cols = Object.keys(c); const ph = cols.map(() => '?').join(',');
    const upd = cols.filter((k) => !['account', 'debt_vtoken', 'collateral_vtoken'].includes(k)).map((k) => `${k}=excluded.${k}`).join(',');
    this.raw.prepare(`INSERT INTO liquidation_candidates(${cols.join(',')}) VALUES(${ph}) ON CONFLICT(account,debt_vtoken,collateral_vtoken) DO UPDATE SET ${upd}`).run(...Object.values(c));
  }
  resolveOldCandidates(runId: string): void { this.raw.prepare("UPDATE liquidation_candidates SET status='resolved' WHERE run_id != ? AND status='active'").run(runId); }
  insertSimulation(runId: string, account: string, status: string, details: unknown): void {
    this.raw.prepare('INSERT INTO simulation_results(run_id,account,status,details,created_at) VALUES(?,?,?,?,?)').run(runId, account.toLowerCase(), status, JSON.stringify(details, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)), Math.floor(Date.now() / 1000));
  }
  insertSnapshot(s: { runId: string; block: number; accountsChecked: number; liquidatable: number; candidates: number; totalDebtUsd: bigint; totalCollateralUsd: bigint; gross: bigint; cost: bigint; net: bigint; durationMs: number }): void {
    this.raw.prepare('INSERT INTO historical_snapshots(run_id,block,accounts_checked,liquidatable,candidates,total_debt_usd,total_collateral_usd,gross_profit_usd,est_cost_usd,net_profit_usd,duration_ms,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(s.runId, s.block, s.accountsChecked, s.liquidatable, s.candidates, s.totalDebtUsd.toString(), s.totalCollateralUsd.toString(), s.gross.toString(), s.cost.toString(), s.net.toString(), s.durationMs, Math.floor(Date.now() / 1000));
  }
}
