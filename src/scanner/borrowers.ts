import { AbiCoder, Interface } from 'ethers';
import { VTOKEN_ABI } from '../blockchain/abis';
import { type Ctx, logInfo, logWarn } from './context';

const iface = new Interface(VTOKEN_ABI);
const BORROW_TOPIC = iface.getEvent('Borrow')!.topicHash;
const ADDRESS_GROUP = 10; // keep each eth_getLogs request small: public nodes reject big ones
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class LogsUnsupportedError extends Error {}

function isLimitError(e: any): boolean {
  const t = `${e?.message ?? ''} ${JSON.stringify(e?.error ?? {})}`.toLowerCase();
  return t.includes('limit exceeded') || t.includes('-32005') || t.includes('429') || t.includes('rate') || t.includes('too many') || t.includes('range');
}

/** Incrementally collects borrower addresses from Borrow events of all Core Pool vTokens. */
export async function collectBorrowers(ctx: Ctx, vTokens: string[], head: number): Promise<{ found: number; scannedTo: number }> {
  const { cfg, rpc, db } = ctx;
  const last = db.getMeta('last_log_block');
  const start = last ? Number(last) + 1 : Math.max(0, head - cfg.scan.lookbackBlocks);
  const end = Math.min(head, start + cfg.scan.maxBlocksPerRun - 1);
  if (start > head) return { found: 0, scannedTo: head };
  const groups: string[][] = [];
  for (let i = 0; i < vTokens.length; i += ADDRESS_GROUP) groups.push(vTokens.slice(i, i + ADDRESS_GROUP));
  let chunk = cfg.scan.logChunkSize; let from = start; let found = 0; let scannedTo = start - 1;
  while (from <= end) {
    const to = Math.min(end, from + chunk - 1);
    try {
      const borrowers: string[] = [];
      for (const g of groups) {
        let attempt = 0;
        while (true) {
          try {
            const logs = await rpc.call(() => rpc.provider.getLogs({ address: g, topics: [BORROW_TOPIC], fromBlock: from, toBlock: to }));
            for (const l of logs) borrowers.push(AbiCoder.defaultAbiCoder().decode(['address', 'uint256', 'uint256', 'uint256'], l.data)[0] as string);
            break;
          } catch (e: any) {
            if (!isLimitError(e) || ++attempt > 3) throw e;
            await sleep(3000 * attempt); // rate limit: wait, do not shrink yet
          }
        }
      }
      found += db.addAccounts(borrowers, to);
      scannedTo = to; from = to + 1; db.setMeta('last_log_block', String(scannedTo));
    } catch (e: any) {
      if (chunk > 500) { chunk = Math.floor(chunk / 2); logWarn(ctx, 'scanner', `getLogs failed, reducing chunk to ${chunk}`); continue; }
      throw new LogsUnsupportedError(`eth_getLogs rejected by the RPC node (${e?.shortMessage ?? e?.message}). The free public BSC endpoint blocks log queries: set the BSC_RPC_URL secret to a provider URL that supports eth_getLogs (Alchemy, QuickNode, NodeReal, Ankr...).`);
    }
  }
  logInfo(ctx, 'scanner', `Borrow logs ${start}..${scannedTo}: ${found} borrower addresses (head ${head})`);
  return { found, scannedTo };
}
