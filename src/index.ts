import { randomUUID } from 'node:crypto';
import { loadConfig } from './config';
import { createRpc } from './blockchain/rpc';
import { Db } from './database/db';
import { runScan } from './scanner/run';
import { buildDashboard } from './dashboard/build';

async function main(): Promise<void> {
  const cmd = process.argv[2];
  const cfg = loadConfig();
  const db = new Db(cfg.database.path);
  const runId = randomUUID();
  try {
    if (cmd === 'scan') {
      const ctx = { cfg, rpc: createRpc(cfg), db, runId };
      const t0 = Date.now();
      try {
        const s = await runScan(ctx);
        db.setMeta('last_scan_ok', String(Math.floor(Date.now() / 1000)));
        console.log(`scan finished in ${Date.now() - t0} ms, block ${s.block}`);
      } catch (e: any) {
        db.log(runId, 'error', 'scan', String(e?.message ?? e));
        db.setEngine('blockchain', 'error', String(e?.shortMessage ?? e?.message ?? e));
        throw e;
      }
    } else if (cmd === 'report') {
      const out = buildDashboard(db, process.env.DASHBOARD_OUT ?? 'dashboard-out');
      console.log(`dashboard written to ${out}`);
    } else {
      console.error('usage: tsx src/index.ts <scan|report>'); process.exitCode = 2;
    }
  } finally { db.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
