import {JsonRpcProvider} from "ethers";
import {config,assertReadOnlyConfig} from "../config.js";
export function createReadOnlyProvider(){assertReadOnlyConfig();return new JsonRpcProvider(config.rpcUrl,config.chainId,{staticNetwork:true});}
export async function getNetworkStatus(){
 const p=createReadOnlyProvider();const [n,b]=await Promise.all([p.getNetwork(),p.getBlockNumber()]);
 if(Number(n.chainId)!==config.chainId)throw new Error(`Wrong chain: expected ${config.chainId}, received ${n.chainId}`);
 return {connected:true,chainId:Number(n.chainId),blockNumber:b,network:"BNB Smart Chain",checkedAt:new Date().toISOString()};
}
