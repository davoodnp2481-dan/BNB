import fs from 'node:fs';
import path from 'node:path';
import { getAddress, isAddress } from 'ethers';

export interface FlashProviderCfg { name: string; token: string; holder: string; feeBps: number }
export interface AppConfig {
  chainId: number;
  rpc: { envVar: string; defaultUrls: string[]; maxRequestsPerSecond: number; retries: number; timeoutMs: number };
  venus: { comptroller: string; bnbMarket: string };
  scan: { lookbackBlocks: number; maxBlocksPerRun: number; logChunkSize: number; maxAccountsPerRun: number; concurrency: number; watchHealthFactor: bigint };
  simulation: {
    assumedGasUnits: bigint; assumedFlashLoanFeeBps: bigint; assumedSwapFeeBps: bigint; assumedSlippageBps: bigint;
    minMarginBps: bigint; dustDebtUsd: bigint; minListNetProfitUsd: bigint; maxPriceAgeSec: number; flashLoanProviders: FlashProviderCfg[];
  };
  database: { path: string };
}

function posInt(v: unknown, name: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) throw new Error(`config: ${name} must be a non-negative integer`);
  return v;
}
function addr(v: unknown, name: string): string {
  if (typeof v !== 'string' || !isAddress(v)) throw new Error(`config: ${name} is not a valid address`);
  return getAddress(v);
}
/** "1.05" -> 1050000000000000000n (no floating point). */
export function parseDecimalToMantissa(s: string): bigint {
  if (!/^\d+(\.\d{1,18})?$/.test(s)) throw new Error(`invalid decimal: ${s}`);
  const [i, f = ''] = s.split('.');
  return BigInt(i) * 10n ** 18n + BigInt(f.padEnd(18, '0'));
}

export function validateConfig(raw: any): AppConfig {
  if (!raw || typeof raw !== 'object') throw new Error('config: empty');
  const chainId = posInt(raw.chainId, 'chainId');
  if (chainId !== 56) throw new Error('config: only BNB Smart Chain (56) is supported');
  const urls = raw.rpc?.defaultUrls;
  if (!Array.isArray(urls) || urls.some((u: unknown) => typeof u !== 'string' || !/^https?:\/\//.test(u))) throw new Error('config: rpc.defaultUrls invalid');
  const providers: FlashProviderCfg[] = (raw.simulation?.flashLoanProviders ?? []).map((p: any, i: number) => ({
    name: String(p.name), token: addr(p.token, `flashLoanProviders[${i}].token`), holder: addr(p.holder, `flashLoanProviders[${i}].holder`), feeBps: posInt(p.feeBps, `flashLoanProviders[${i}].feeBps`),
  }));
  return {
    chainId,
    rpc: {
      envVar: String(raw.rpc.envVar ?? 'BSC_RPC_URL'), defaultUrls: urls,
      maxRequestsPerSecond: Math.max(1, posInt(raw.rpc.maxRequestsPerSecond, 'rpc.maxRequestsPerSecond')),
      retries: posInt(raw.rpc.retries, 'rpc.retries'), timeoutMs: posInt(raw.rpc.timeoutMs, 'rpc.timeoutMs'),
    },
    venus: { comptroller: addr(raw.venus?.comptroller, 'venus.comptroller'), bnbMarket: addr(raw.venus?.bnbMarket, 'venus.bnbMarket') },
    scan: {
      lookbackBlocks: posInt(raw.scan.lookbackBlocks, 'scan.lookbackBlocks'), maxBlocksPerRun: posInt(raw.scan.maxBlocksPerRun, 'scan.maxBlocksPerRun'),
      logChunkSize: Math.max(100, posInt(raw.scan.logChunkSize, 'scan.logChunkSize')), maxAccountsPerRun: posInt(Number(process.env.MAX_ACCOUNTS_PER_RUN ?? raw.scan.maxAccountsPerRun), 'scan.maxAccountsPerRun'),
      concurrency: Math.max(1, posInt(raw.scan.concurrency, 'scan.concurrency')), watchHealthFactor: parseDecimalToMantissa(String(raw.scan.watchHealthFactor)),
    },
    simulation: {
      assumedGasUnits: BigInt(posInt(raw.simulation.assumedGasUnits, 'simulation.assumedGasUnits')),
      assumedFlashLoanFeeBps: BigInt(posInt(raw.simulation.assumedFlashLoanFeeBps, 'simulation.assumedFlashLoanFeeBps')),
      assumedSwapFeeBps: BigInt(posInt(raw.simulation.assumedSwapFeeBps, 'simulation.assumedSwapFeeBps')),
      assumedSlippageBps: BigInt(posInt(raw.simulation.assumedSlippageBps, 'simulation.assumedSlippageBps')),
      minMarginBps: BigInt(posInt(raw.simulation.minMarginBps, 'simulation.minMarginBps')),
      dustDebtUsd: parseDecimalToMantissa(String(raw.simulation.dustDebtUsd ?? '1.00')),
      minListNetProfitUsd: parseDecimalToMantissa(String(raw.simulation.minListNetProfitUsd ?? '1.00')),
      maxPriceAgeSec: posInt(raw.simulation.maxPriceAgeSec, 'simulation.maxPriceAgeSec'), flashLoanProviders: providers,
    },
    database: { path: String(process.env.DB_PATH ?? raw.database?.path ?? 'data/bnb-lab.sqlite') },
  };
}

export function loadConfig(file = path.resolve(process.cwd(), 'config/default.json')): AppConfig {
  return validateConfig(JSON.parse(fs.readFileSync(file, 'utf8')));
}
