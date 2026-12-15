import { Contract } from 'ethers';
import { COMPTROLLER_ABI, ORACLE_ABI } from '../blockchain/abis';
import type { MarketMeta } from '../types';
import { type Ctx } from '../scanner/context';
import type { PriceRecord } from './validate';

/** Reads the price used by the Venus protocol itself: Comptroller.oracle().getUnderlyingPrice(vToken). */
export async function readPrices(ctx: Ctx, markets: MarketMeta[], block: number): Promise<Map<string, PriceRecord>> {
  const { rpc, cfg, db, runId } = ctx;
  const comptroller = new Contract(cfg.venus.comptroller, COMPTROLLER_ABI, rpc.provider);
  const oracleAddr: string = await rpc.call(() => comptroller.oracle({ blockTag: block }));
  const oracle = new Contract(oracleAddr, ORACLE_ABI, rpc.provider);
  const out = new Map<string, PriceRecord>();
  for (const m of markets) {
    const readAt = Math.floor(Date.now() / 1000);
    let rec: PriceRecord;
    try {
      const price = BigInt(await rpc.call(() => oracle.getUnderlyingPrice(m.vToken, { blockTag: block })));
      rec = price > 0n ? { vToken: m.vToken, price, block, readAt, status: 'ok' } : { vToken: m.vToken, price: null, block, readAt, status: 'invalid', detail: 'oracle returned 0' };
    } catch (e: any) {
      rec = { vToken: m.vToken, price: null, block, readAt, status: 'error', detail: String(e?.shortMessage ?? e?.message ?? e).slice(0, 200) };
    }
    out.set(m.vToken.toLowerCase(), rec);
    db.insertPrice(runId, rec);
  }
  return out;
}
