import { Contract, getAddress } from 'ethers';
import { COMPTROLLER_ABI, ERC20_ABI, VTOKEN_ABI } from '../blockchain/abis';
import type { MarketMeta } from '../types';
import { type Ctx, logWarn } from './context';

/** Discovers Core Pool markets on-chain from the official Comptroller. No market address is hard-coded. */
let cache: { at: number; markets: MarketMeta[] } | null = null;
const CACHE_TTL_SEC = 3600; // collateral factors change only by governance; refresh hourly in long-running mode

export async function loadMarkets(ctx: Ctx, comptroller: Contract, block: number): Promise<MarketMeta[]> {
  if (cache && Date.now() / 1000 - cache.at < CACHE_TTL_SEC) return cache.markets;
  const markets = await loadMarketsUncached(ctx, comptroller, block);
  if (markets.length > 0) cache = { at: Date.now() / 1000, markets };
  return markets;
}

async function loadMarketsUncached(ctx: Ctx, comptroller: Contract, block: number): Promise<MarketMeta[]> {
  const { rpc, cfg } = ctx;
  const all: string[] = Array.from(await rpc.call(() => comptroller.getAllMarkets({ blockTag: block })) as string[]).map((a) => getAddress(a));
  const out: MarketMeta[] = [];
  for (const vToken of all) {
    try {
      const vc = new Contract(vToken, VTOKEN_ABI, rpc.provider);
      const m = await rpc.call(() => comptroller.markets(vToken, { blockTag: block }));
      if (!m[0]) continue; // not listed
      const symbol = String(await rpc.call(() => vc.symbol({ blockTag: block })));
      let underlying: string | null = null; let underlyingSymbol = 'BNB'; let decimals = 18;
      if (vToken.toLowerCase() !== cfg.venus.bnbMarket.toLowerCase()) {
        underlying = getAddress(await rpc.call(() => vc.underlying({ blockTag: block })));
        const erc = new Contract(underlying, ERC20_ABI, rpc.provider);
        underlyingSymbol = String(await rpc.call(() => erc.symbol({ blockTag: block })));
        decimals = Number(await rpc.call(() => erc.decimals({ blockTag: block })));
      }
      let share: bigint | null = null;
      try { share = BigInt(await rpc.call(() => vc.protocolSeizeShareMantissa({ blockTag: block }))); } catch { share = null; }
      const meta: MarketMeta = { vToken, symbol, underlying, underlyingSymbol, decimals, collateralFactor: BigInt(m[1]), liquidationThreshold: BigInt(m[3]), protocolSeizeShare: share };
      out.push(meta);
      ctx.db.upsertMarket({ vtoken: vToken.toLowerCase(), symbol, underlying, underlyingSymbol, decimals, collateralFactor: meta.collateralFactor });
    } catch (e: any) {
      logWarn(ctx, 'venus', `skipping market ${vToken}: ${e?.shortMessage ?? e?.message ?? e}`);
    }
  }
  return out;
}
