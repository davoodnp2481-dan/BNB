import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from '../database/db';

/** Exports REAL database content to data.json (all USD values as 1e18 integer strings) next to the static page. */
export function collectDashboardData(db: Db) {
  const r = db.raw;
  const cands = r.prepare("SELECT * FROM liquidation_candidates WHERE status='active' ORDER BY checked_at DESC LIMIT 1000").all() as any[];
  const sims = r.prepare("SELECT run_id, account, details FROM simulation_results WHERE run_id IN (SELECT DISTINCT run_id FROM liquidation_candidates WHERE status='active')").all() as { run_id: string; account: string; details: string }[];
  const simMap = new Map(sims.map((x) => [`${x.run_id}:${x.account}`, x.details]));
  const candidates = cands.map((c) => {
    let sim: unknown = null;
    const d = simMap.get(`${c.run_id}:${c.account}`);
    if (d) { try { sim = JSON.parse(d); } catch { sim = null; } }
    return { ...c, sim };
  });
  return {
    generatedAt: Math.floor(Date.now() / 1000),
    mode: 'read-only + simulation (no transactions are ever sent)',
    engines: r.prepare('SELECT * FROM engine_status ORDER BY engine').all(),
    latestSnapshot: r.prepare('SELECT * FROM historical_snapshots ORDER BY id DESC LIMIT 1').get() ?? null,
    history: r.prepare('SELECT block,accounts_checked,liquidatable,candidates,total_debt_usd,total_collateral_usd,gross_profit_usd,est_cost_usd,net_profit_usd,created_at FROM historical_snapshots ORDER BY id DESC LIMIT 100').all(),
    settings: { dustDebtUsd: db.getMeta('dust_debt_usd') ?? '0', minNetProfitUsd: db.getMeta('min_list_profit_usd') ?? '0' },
    candidates,
    markets: r.prepare('SELECT vtoken, symbol, underlying, underlying_symbol FROM markets').all(),
    totals: r.prepare('SELECT COUNT(*) AS accounts, SUM(last_status=\'liquidatable\') AS liquidatable, SUM(last_status=\'watch\') AS watch, SUM(last_checked_at IS NOT NULL) AS checked FROM accounts').get(),
    logs: r.prepare("SELECT ts,level,engine,message FROM system_logs WHERE level IN ('warn','error') ORDER BY id DESC LIMIT 50").all(),
  };
}

export function buildDashboard(db: Db, outDir: string): string {
  const data = collectDashboardData(db);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'data.json'), JSON.stringify(data));
  const here = path.dirname(fileURLToPath(import.meta.url));
  fs.copyFileSync(path.join(here, 'index.html'), path.join(outDir, 'index.html'));
  return outDir;
}
