import { AbiCoder, Interface } from 'ethers';
import { VTOKEN_ABI } from '../blockchain/abis';
import { type Ctx, logInfo, logWarn } from './context';

const iface = new Interface(VTOKEN_ABI);
const BORROW_TOPIC = iface.getEvent('Borrow')!.topicHash;
const coder = AbiCoder.defaultAbiCoder();
let chunkLimit = 20000; // lowered automatically when the RPC rejects a range

export class LogsUnsupportedError extends Error {
  constructor(detail: string) {
    super(detail.includes('eth_getLogs rejected') ? detail
      : `eth_getLogs rejected by the RPC node (${detail}). The free public BSC endpoint blocks log queries: set the BSC_RPC_URL secret to a provider URL that supports eth_getLogs (Alchemy, QuickNode, NodeReal, Ankr...).`);
    this.name = 'LogsUnsupportedError';
  }
}

export interface BorrowerScanResult { found: number; scannedTo: number; backfillPct: number | null }

/** Scans Borrow logs in [from, to] with adaptive chunk size. Saves progress through onProgress after each chunk. */
async function scanRange(ctx: Ctx, vTokens: string[], from: number, to: number, onProgress: (scannedTo: number) => void): Promise<{ found: number; scannedTo: number }> {
  const { cfg, rpc, db } = ctx;
  let chunk = Math.min(chunkLimit, cfg.scan.logChunkSize);
  let cursor = from; let found = 0; let scannedTo = from - 1;
  while (cursor <= to) {
    const end = Math.min(to, cursor + chunk - 1);
    try {
      const logs = await rpc.call(() => rpc.provider.getLogs({ address: vTokens, topics: [BORROW_TOPIC], fromBlock: cursor, toBlock: end }));
      const borrowers = logs.map((l) => coder.decode(['address', 'uint256', 'uint256', 'uint256'], l.data)[0] as string);
      found += db.addAccounts(borrowers, end);
      scannedTo = end; cursor = end + 1; onProgress(scannedTo);
      chunk = Math.min(chunk * 2, chunkLimit);
    } catch (e: any) {
      if (chunk > 200) { chunk = Math.floor(chunk / 2); chunkLimit = chunk; logWarn(ctx, 'scanner', `getLogs failed, chunk reduced to ${chunk}: ${e?.shortMessage ?? e?.message}`); continue; }
      throw new LogsUnsupportedError(String(e?.shortMessage ?? e?.message ?? e));
    }
  }
  return { found, scannedTo };
}

/** Binary search for the first block where the contract has code (needs an archive-capable RPC). */
export async function findDeploymentBlock(ctx: Ctx, address: string, head: number): Promise<number> {
  const { rpc } = ctx; let lo = 1, hi = head;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const code = await rpc.call(() => rpc.provider.getCode(address, mid));
    if (code !== '0x') hi = mid; else lo = mid + 1;
  }
  return lo;
}

async function resolveBackfillStart(ctx: Ctx, head: number): Promise<number | null> {
  const env = process.env.BACKFILL_START_BLOCK;
  if (env && /^\d+$/.test(env)) return Number(env);
  const saved = ctx.db.getMeta('backfill_start');
  if (saved && saved !== 'unavailable') return Number(saved);
  if (saved === 'unavailable') return null;
  try {
    const b = await findDeploymentBlock(ctx, ctx.cfg.venus.comptroller, head);
    if (b > head - 50_000_000) throw new Error(`implausible deployment block ${b} (RPC may be pruned)`);
    ctx.db.setMeta('backfill_start', String(b));
    logInfo(ctx, 'scanner', `Comptroller deployment block found: ${b}`);
    return b;
  } catch (e: any) {
    ctx.db.setMeta('backfill_start', 'unavailable');
    logWarn(ctx, 'scanner', `cannot detect deployment block (${e?.shortMessage ?? e?.message}). History backfill disabled: set env BACKFILL_START_BLOCK to enable.`);
    return null;
  }
}

/** Forward scan (new borrows) + historical backfill (all past borrows since Venus launch). */
export async function collectBorrowers(ctx: Ctx, vTokens: string[], head: number): Promise<BorrowerScanResult> {
  const { cfg, db } = ctx;
  let found = 0;
  // ---- forward
  const last = db.getMeta('last_log_block');
  const start = last ? Number(last) + 1 : Math.max(0, head - cfg.scan.lookbackBlocks);
  if (!last) db.setMeta('forward_start', String(start));
  let scannedTo = last ? Number(last) : start - 1;
  if (start <= head) {
    const end = Math.min(head, start + cfg.scan.maxBlocksPerRun - 1);
    const r = await scanRange(ctx, vTokens, start, end, (b) => db.setMeta('last_log_block', String(b)));
    found += r.found; scannedTo = r.scannedTo;
  }
  // ---- backfill
  let pct: number | null = null;
  if (db.getMeta('backfill_done') !== '1') {
    const bStart = await resolveBackfillStart(ctx, head);
    if (bStart !== null) {
      if (!db.getMeta('forward_start')) db.setMeta('forward_start', String(Math.max(0, head - cfg.scan.lookbackBlocks)));
      const bEnd = Number(db.getMeta('forward_start')) - 1;
      const cursor = Number(db.getMeta('backfill_cursor') ?? bStart);
      if (cursor > bEnd) { db.setMeta('backfill_done', '1'); pct = 100; }
      else {
        const budget = Math.max(1000, Number(process.env.BACKFILL_BLOCKS_PER_RUN ?? 1_000_000));
        const r = await scanRange(ctx, vTokens, cursor, Math.min(bEnd, cursor + budget - 1), (b) => db.setMeta('backfill_cursor', String(b + 1)));
        found += r.found;
        if (r.scannedTo >= bEnd) { db.setMeta('backfill_done', '1'); pct = 100; }
        else pct = Math.floor(((r.scannedTo - bStart) * 100) / Math.max(1, bEnd - bStart));
      }
    }
  } else pct = 100;
  logInfo(ctx, 'scanner', `borrow logs: forward to ${scannedTo} (head ${head}), +${found} addresses, history backfill ${pct === null ? 'disabled' : pct + '%'}`);
  return { found, scannedTo, backfillPct: pct };
}
