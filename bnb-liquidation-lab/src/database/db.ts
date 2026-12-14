import Database from "better-sqlite3";
import {mkdirSync} from "node:fs";import {dirname} from "node:path";import {config} from "../config.js";
mkdirSync(dirname(config.databasePath),{recursive:true});export const db=new Database(config.databasePath);db.pragma("journal_mode = WAL");
db.exec(`CREATE TABLE IF NOT EXISTS system_logs(id INTEGER PRIMARY KEY AUTOINCREMENT,level TEXT NOT NULL,message TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS scan_runs(id INTEGER PRIMARY KEY AUTOINCREMENT,chain_id INTEGER NOT NULL,block_number INTEGER,status TEXT NOT NULL,details TEXT,created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS simulation_results(id INTEGER PRIMARY KEY AUTOINCREMENT,candidate_id TEXT NOT NULL,gross_profit_usd TEXT,total_cost_usd TEXT,net_profit_usd TEXT,status TEXT NOT NULL,assumptions TEXT NOT NULL,created_at TEXT NOT NULL);`);
export function log(level:string,message:string){db.prepare("INSERT INTO system_logs(level,message,created_at) VALUES(?,?,?)").run(level,message,new Date().toISOString());}
