export interface VenusDeploymentManifest{chainId:number;status:string;contracts:Record<string,string>}
export function validateManifest(m:VenusDeploymentManifest){
 if(m.chainId!==56)throw new Error("Manifest is not for BNB Chain (56).");
 if(m.status!=="VERIFIED")throw new Error("Venus deployment manifest is not verified; live account scanning is disabled.");
 if(!Object.keys(m.contracts).length)throw new Error("Verified contract addresses are missing.");
 for(const [k,a] of Object.entries(m.contracts))if(!/^0x[a-fA-F0-9]{40}$/.test(a))throw new Error(`Invalid address for ${k}`);
}
export function scannerReadiness(m:VenusDeploymentManifest){try{validateManifest(m);return {ready:true,reason:"Verified manifest accepted."}}catch(e){return {ready:false,reason:e instanceof Error?e.message:"Unknown error"}}}
