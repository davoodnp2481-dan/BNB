import "dotenv/config";
export const config={rpcUrl:process.env.BNB_RPC_URL??"",port:Number(process.env.PORT??3000),databasePath:process.env.DATABASE_PATH??"./data/lab.sqlite",chainId:56};
export function assertReadOnlyConfig(){if(!config.rpcUrl)throw new Error("BNB_RPC_URL is required. Copy .env.example to .env.");}
