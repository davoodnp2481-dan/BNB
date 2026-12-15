// Long-running service: scans continuously and serves the LIVE dashboard (read-only, no transactions).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { Contract, isAddress } from 'ethers';
import { COMPTROLLER_ABI } from '../blockchain/abis';
import { loadConfig } from '../config';
import { createRpc } from '../blockchain/rpc';
import { Db } from '../database/db';
import { runScan } from '../scanner/run';
import { collectDashboardData } from '../dashboard/build';

const cfg = loadConfig();
const db = new Db(cfg.database.path);
const rpc = createRpc(cfg);
const intervalMs = Math.max(15, Number(process.env.SCAN_INTERVAL_SEC ?? 120)) * 1000;
const port = Number(process.env.PORT ?? 8080);
const html = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../dashboard/index.html'));

let running = false;
let failures = 0;
async function tick(): Promise<void> {
  if (running) return; // never overlap scans
  running = true;
  const runId = randomUUID();
  try {
    const s = await runScan({ cfg, rpc, db, runId });
    db.setMeta('last_scan_ok', String(Math.floor(Date.now() / 1000)));
    failures = 0;
    console.log(`scan ok: block ${s.block}, checked ${s.accountsChecked}, candidates ${s.candidates}`);
  } catch (e: any) {
    failures++;
    const msg = String(e?.shortMessage ?? e?.message ?? e);
    db.log(runId, 'error', 'server', msg);
    db.setEngine('blockchain', 'error', msg);
    console.error('scan failed:', msg);
  } finally { running = false; }
}

let lastVerify = 0;
const server = http.createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0];
  try {
    if (url === '/healthz') { res.writeHead(200).end('ok'); return; }
    if (url === '/verify') {
      const account = new URL(req.url ?? '/', 'http://x').searchParams.get('account') ?? '';
      if (!isAddress(account)) { res.writeHead(400).end('bad address'); return; }
      if (Date.now() - lastVerify < 1500) { res.writeHead(429).end('slow down'); return; }
      lastVerify = Date.now();
      void (async () => {
        try {
          const c = new Contract(cfg.venus.comptroller, COMPTROLLER_ABI, rpc.provider);
          const block = await rpc.call(() => rpc.provider.getBlockNumber());
          const r = await rpc.call(() => c.getAccountLiquidity(account, { blockTag: block }));
          res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify({ block, error: String(r[0]), liquidity: String(r[1]), shortfall: String(r[2]) }));
        } catch (e: any) { res.writeHead(500).end(String(e?.shortMessage ?? 'error')); }
      })();
      return;
    }
    if (url === '/data.json') {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(collectDashboardData(db)));
      return;
    }
    if (url === '/' || url === '/index.html') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(html); return; }
    res.writeHead(404).end('not found');
  } catch (e: any) { res.writeHead(500).end('error'); console.error(e); }
});
server.listen(port, '0.0.0.0', () => console.log(`live dashboard on :${port}, scan every ${intervalMs / 1000}s`));

// back off a little after repeated failures (rate limits / RPC down), then resume
const timer = setInterval(() => { if (failures < 3 || Date.now() % 5 === 0) void tick(); }, intervalMs);
void tick();
const stop = () => { clearInterval(timer); server.close(); db.close(); process.exit(0); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
