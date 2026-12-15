import { FallbackProvider, JsonRpcProvider, Network, type Provider } from 'ethers';
import type { AppConfig } from '../config';

export class Throttle {
  private next = 0;
  constructor(private readonly perSecond: number) {}
  async wait(): Promise<void> {
    const interval = 1000 / this.perSecond;
    const now = Date.now();
    const slot = Math.max(now, this.next);
    this.next = slot + interval;
    if (slot > now) await new Promise((r) => setTimeout(r, slot - now));
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Retries transient RPC failures with exponential backoff. Contract reverts are NOT retried. */
export async function withRetry<T>(fn: () => Promise<T>, retries: number, baseDelayMs = 400): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try { return await fn(); } catch (e: any) {
      lastErr = e;
      if (e?.code === 'CALL_EXCEPTION' || e?.code === 'INVALID_ARGUMENT') throw e;
      if (attempt < retries) await sleep(baseDelayMs * 2 ** attempt);
    }
  }
  throw lastErr;
}

export interface Rpc { provider: Provider; call<T>(fn: () => Promise<T>): Promise<T> }

export function createRpc(cfg: AppConfig, env: NodeJS.ProcessEnv = process.env): Rpc {
  const fromEnv = (env[cfg.rpc.envVar] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const urls = fromEnv.length > 0 ? fromEnv : cfg.rpc.defaultUrls;
  for (const u of urls) if (!/^https?:\/\//.test(u)) throw new Error('RPC URL must start with http(s)://');
  const network = Network.from(cfg.chainId);
  const providers = urls.map((u) => new JsonRpcProvider(u, network, { staticNetwork: network, batchMaxCount: 1 }));
  const provider: Provider = providers.length === 1
    ? providers[0]
    : new FallbackProvider(providers.map((p, i) => ({ provider: p, priority: i + 1, stallTimeout: cfg.rpc.timeoutMs / 4, weight: 1 })), network, { quorum: 1 });
  const throttle = new Throttle(cfg.rpc.maxRequestsPerSecond);
  return {
    provider,
    call: async <T>(fn: () => Promise<T>) => withRetry(async () => { await throttle.wait(); return fn(); }, cfg.rpc.retries),
  };
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) { const i = idx++; if (i >= items.length) return; out[i] = await fn(items[i], i); }
  });
  await Promise.all(workers);
  return out;
}
