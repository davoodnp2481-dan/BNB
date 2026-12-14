import express from "express";import {getNetworkStatus} from "./blockchain/rpc.js";import {db} from "./database/db.js";import {scannerReadiness} from "./scanner/venus.js";import manifest from "../config/venus-core.json" with {type:"json"};
const app=express();app.use(express.static("src/dashboard"));
app.get("/api/status",async(_req,res)=>{try{const network=await getNetworkStatus();res.json({network,venus:scannerReadiness(manifest),mode:"READ_ONLY_SIMULATION",recentRuns:db.prepare("SELECT * FROM scan_runs ORDER BY id DESC LIMIT 10").all()})}catch(e){res.status(503).json({mode:"READ_ONLY_SIMULATION",connected:false,error:e instanceof Error?e.message:"Unknown error"})}});
app.get("/api/logs",(_req,res)=>res.json(db.prepare("SELECT * FROM system_logs ORDER BY id DESC LIMIT 50").all()));
app.listen(Number(process.env.PORT??3000),()=>console.log("BNB Liquidation Lab: http://localhost:3000"));
