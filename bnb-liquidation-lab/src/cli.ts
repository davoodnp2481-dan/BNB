import {getNetworkStatus} from "./blockchain/rpc.js";import {db,log} from "./database/db.js";import {scannerReadiness} from "./scanner/venus.js";import manifest from "../config/venus-core.json" with {type:"json"};
async function main(){if((process.argv[2]??"scan")!=="scan")throw new Error("Unknown command");const network=await getNetworkStatus();const venus=scannerReadiness(manifest);
 db.prepare("INSERT INTO scan_runs(chain_id,block_number,status,details,created_at) VALUES(?,?,?,?,?)").run(network.chainId,network.blockNumber,venus.ready?"READY":"BLOCKED",JSON.stringify({network,venus}),new Date().toISOString());
 log("INFO",`RPC connected at block ${network.blockNumber}; Venus scanner: ${venus.reason}`);console.log(JSON.stringify({network,venusScanner:venus},null,2));}
main().catch(e=>{console.error(e);process.exitCode=1});
