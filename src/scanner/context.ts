import type { AppConfig } from '../config';
import type { Rpc } from '../blockchain/rpc';
import type { Db } from '../database/db';
export interface Ctx { cfg: AppConfig; rpc: Rpc; db: Db; runId: string }
export const logInfo = (c: Ctx, engine: string, msg: string) => { c.db.log(c.runId, 'info', engine, msg); console.log(`[${engine}] ${msg}`); };
export const logWarn = (c: Ctx, engine: string, msg: string) => { c.db.log(c.runId, 'warn', engine, msg); console.warn(`[${engine}] WARN ${msg}`); };
export const logError = (c: Ctx, engine: string, msg: string) => { c.db.log(c.runId, 'error', engine, msg); console.error(`[${engine}] ERROR ${msg}`); };
