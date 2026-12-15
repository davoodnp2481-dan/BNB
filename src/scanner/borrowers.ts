import { AbiCoder, Interface } from 'ethers';
import { VTOKEN_ABI } from '../blockchain/abis';
import { type Ctx, logInfo, logWarn } from './context';

const iface = new Interface(VTOKEN_ABI);
const BORROW_TOPIC = iface.getEvent('Borrow')!.topicHash;

/** Incrementally collects borrower addresses from Borrow events of all Core Pool vTokens. */
export async function collectBorrowers(ctx: Ctx, vTokens: string[], head: number): Promise<{ found: number; scannedTo: number }> {
  const { cfg, rpc, db } = ctx;
  const last = db.getMeta('last_log_block');
  const start = last ? Number(last) + 1 : Math.max(0, head - cfg.scan.lookbackBlocks);
  const end = Math.min(head, start + cfg.scan.maxBlocksPerRun - 1);
  if (start > head) return { found: 0, scannedTo: head };
  let chunk = cfg.scan.logChunkSize; let from = start; let found = 0; let scannedTo = start - 1;
  while (from <= end) {
    const to = Math.min(end, from + chunk - 1);
    try {
      const logs = await rpc.call(() => rpc.provider.getLogs({ address: vTokens, topics: [BORROW_TOPIC], fromBlock: from, toBlock: to }));
      const borrowers = logs.map((l) => AbiCoder.defaultAbiCoder().decode(['address', 'uint256', 'uint256', 'uint256'], l.data)[0] as string);
      found += db.addAccounts(borrowers, to);
      scannedTo = to; from = to + 1; db.setMeta('last_log_block', String(scannedTo));
    } catch (e: any) {
      if (chunk > 200) { chunk = Math.floor(chunk / 2); logWarn(ctx, 'scanner', `getLogs failed, reducing chunk to ${chunk}: ${e?.shortMessage ?? e?.message}`); continue; }
      throw e;
    }
  }
  logInfo(ctx, 'scanner', `Borrow logs ${start}..${scannedTo}: ${found} borrower addresses (head ${head})`);
  return { found, scannedTo };
}
