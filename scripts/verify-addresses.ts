// Verifies on-chain that the configured official addresses behave like the expected Venus contracts.
import { Contract } from 'ethers';
import { loadConfig } from '../src/config';
import { createRpc } from '../src/blockchain/rpc';
import { COMPTROLLER_ABI, VTOKEN_ABI, ORACLE_ABI } from '../src/blockchain/abis';

const cfg = loadConfig(); const rpc = createRpc(cfg);
const block = await rpc.call(() => rpc.provider.getBlockNumber());
const c = new Contract(cfg.venus.comptroller, COMPTROLLER_ABI, rpc.provider);
const markets: string[] = Array.from(await rpc.call(() => c.getAllMarkets()) as string[]);
console.log(`block ${block}: Comptroller lists ${markets.length} markets`);
if (!markets.map((m) => m.toLowerCase()).includes(cfg.venus.bnbMarket.toLowerCase())) throw new Error('vBNB not found in getAllMarkets()');
const vbnb = new Contract(cfg.venus.bnbMarket, VTOKEN_ABI, rpc.provider);
console.log('vBNB symbol:', await rpc.call(() => vbnb.symbol()));
const oracleAddr: string = await rpc.call(() => c.oracle());
const o = new Contract(oracleAddr, ORACLE_ABI, rpc.provider);
console.log('oracle:', oracleAddr, 'BNB price (1e18):', String(await rpc.call(() => o.getUnderlyingPrice(cfg.venus.bnbMarket))));
console.log('closeFactor:', String(await rpc.call(() => c.closeFactorMantissa())));
console.log('OK: configured addresses verified on-chain');
