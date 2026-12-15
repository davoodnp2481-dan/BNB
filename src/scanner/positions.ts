import { Contract } from 'ethers';
import { COMPTROLLER_ABI, VTOKEN_ABI } from '../blockchain/abis';
import type { AssetPosition, MarketMeta } from '../types';
import type { Ctx } from './context';

export interface AccountSnapshot { account: string; positions: AssetPosition[]; onChain: { liquidity: bigint; shortfall: bigint }; error: string | null }

export async function fetchAccount(ctx: Ctx, account: string, markets: Map<string, MarketMeta>, prices: Map<string, bigint | null>, block: number): Promise<AccountSnapshot> {
  const { rpc, cfg } = ctx;
  const comptroller = new Contract(cfg.venus.comptroller, COMPTROLLER_ABI, rpc.provider);
  const liq = await rpc.call(() => comptroller.getAccountLiquidity(account, { blockTag: block }));
  const onChain = { liquidity: BigInt(liq[1]), shortfall: BigInt(liq[2]) };
  if (BigInt(liq[0]) !== 0n) return { account, positions: [], onChain, error: `getAccountLiquidity error code ${liq[0]}` };
  const assets: string[] = Array.from(await rpc.call(() => comptroller.getAssetsIn(account, { blockTag: block })) as string[]);
  const positions: AssetPosition[] = [];
  for (const a of assets) {
    const meta = markets.get(a.toLowerCase());
    if (!meta) continue;
    const vc = new Contract(meta.vToken, VTOKEN_ABI, rpc.provider);
    const s = await rpc.call(() => vc.getAccountSnapshot(account, { blockTag: block }));
    if (BigInt(s[0]) !== 0n) return { account, positions, onChain, error: `getAccountSnapshot error code ${s[0]} on ${meta.symbol}` };
    positions.push({ vToken: meta.vToken, vTokenBalance: BigInt(s[1]), borrowBalance: BigInt(s[2]), exchangeRate: BigInt(s[3]), price: prices.get(meta.vToken.toLowerCase()) ?? null });
  }
  return { account, positions, onChain, error: null };
}
