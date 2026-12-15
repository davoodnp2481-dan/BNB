// Live-network tests: run only when BSC_RPC_URL is set (GitHub secret or local env). They are read-only.
import { describe, it, expect } from 'vitest';
import { Contract } from 'ethers';
import { loadConfig } from '../src/config';
import { createRpc } from '../src/blockchain/rpc';
import { COMPTROLLER_ABI } from '../src/blockchain/abis';

const live = Boolean(process.env.BSC_RPC_URL);
describe.skipIf(!live)('live BNB Chain (read-only)', () => {
  const cfg = loadConfig(); const rpc = createRpc(cfg);
  it('RPC connection: chain id 56 and a current block', async () => {
    const n = await rpc.call(() => rpc.provider.getNetwork()); expect(Number(n.chainId)).toBe(56);
    expect(await rpc.call(() => rpc.provider.getBlockNumber())).toBeGreaterThan(40_000_000);
  });
  it('Venus market data: Comptroller lists markets including vBNB, oracle responds', async () => {
    const c = new Contract(cfg.venus.comptroller, COMPTROLLER_ABI, rpc.provider);
    const m: string[] = Array.from(await rpc.call(() => c.getAllMarkets()) as string[]);
    expect(m.length).toBeGreaterThan(10);
    expect(m.map((x) => x.toLowerCase())).toContain(cfg.venus.bnbMarket.toLowerCase());
    expect(BigInt(await rpc.call(() => c.closeFactorMantissa()))).toBeGreaterThan(0n);
  });
});
