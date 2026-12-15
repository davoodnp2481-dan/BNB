import { Contract, Network } from 'ethers';
import { COMPTROLLER_ABI, ERC20_ABI, LIQUIDATOR_ABI } from '../blockchain/abis';
import { mapLimit } from '../blockchain/rpc';
import { applyMantissa, capRepayBySeizable, computeMaxRepay, evaluateAccount, formatUsd, liquidatorSeizeTokens, usdValue, vTokensToUnderlying } from '../analyzer/math';
import { validatePrice } from '../oracle/validate';
import { readPrices } from '../oracle/prices';
import { calculateProfit } from '../simulator/profit';
import { simulateFlashLoan, type FlashProvider } from '../simulator/flashloan';
import { analyzeRisk } from '../risk/risk';
import { verifyShortfall } from '../analyzer/verify';
import { interpretShadow, type ShadowResult } from '../simulator/shadow';
import type { MarketMeta } from '../types';
import { collectBorrowers, LogsUnsupportedError, type BorrowerScanResult } from './borrowers';
import { type Ctx, logError, logInfo, logWarn } from './context';
import { loadMarkets } from './markets';
import { fetchAccount } from './positions';

export interface ScanSummary { block: number; accountsChecked: number; liquidatable: number; candidates: number; netProfitUsd: bigint }

async function loadFlashProviders(ctx: Ctx, block: number): Promise<FlashProvider[]> {
  const out: FlashProvider[] = [];
  for (const p of ctx.cfg.simulation.flashLoanProviders) {
    try {
      const erc = new Contract(p.token, ERC20_ABI, ctx.rpc.provider);
      const bal = BigInt(await ctx.rpc.call(() => erc.balanceOf(p.holder, { blockTag: block })));
      out.push({ name: p.name, token: p.token, availableLiquidity: bal, feeBps: BigInt(p.feeBps) });
    } catch (e: any) { logWarn(ctx, 'simulator', `could not read liquidity for provider ${p.name}: ${e?.shortMessage ?? e?.message}`); }
  }
  return out;
}

export async function runScan(ctx: Ctx): Promise<ScanSummary> {
  const t0 = Date.now(); const { cfg, rpc, db, runId } = ctx;
  const nowSec = () => Math.floor(Date.now() / 1000);
  // ---- blockchain engine
  const net: Network = await rpc.call(() => rpc.provider.getNetwork());
  if (Number(net.chainId) !== cfg.chainId) throw new Error(`wrong chain id ${net.chainId}`);
  let head = await rpc.call(() => rpc.provider.getBlockNumber());
  db.setEngine('blockchain', 'ok', `connected, chain ${cfg.chainId}, block ${head}`);
  logInfo(ctx, 'blockchain', `connected, head block ${head}`);
  const comptroller = new Contract(cfg.venus.comptroller, COMPTROLLER_ABI, rpc.provider);

  // ---- venus markets
  const markets = await loadMarkets(ctx, comptroller, head);
  if (markets.length === 0) { db.setEngine('venus', 'error', 'no markets discovered'); throw new Error('no Venus markets discovered (is the Comptroller address correct?)'); }
  const byVToken = new Map<string, MarketMeta>(markets.map((m) => [m.vToken.toLowerCase(), m]));
  const cfMap = new Map<string, bigint>(markets.map((m) => [m.vToken.toLowerCase(), m.liquidationThreshold]));
  // ---- account scanner
  let found: BorrowerScanResult = { found: 0, scannedTo: head, backfillPct: null }; let discoveryError: string | null = null;
  try { found = await collectBorrowers(ctx, markets.map((m) => m.vToken), head); }
  catch (e: any) { discoveryError = String(e?.message ?? e); logError(ctx, 'scanner', discoveryError); }
  const toCheck = db.accountsToCheck(cfg.scan.maxAccountsPerRun);
  db.setEngine('scanner', discoveryError ? 'error' : 'ok', discoveryError ?? `${toCheck.length} accounts queued; history backfill ${found.backfillPct === null ? 'disabled' : found.backfillPct + '%'}`);
  // state reads below use a FRESH block: the log scan/backfill can take a while, so prices must not look stale and old state may be pruned
  head = await rpc.call(() => rpc.provider.getBlockNumber());
  // Venus requires liquidations to go through its Liquidator contract, which sends part of the seized collateral to the protocol treasury.
  let treasuryPercent: bigint | null = null; let liquidatorAddr: string | null = null;
  try {
    liquidatorAddr = await rpc.call(() => comptroller.liquidatorContract({ blockTag: head }));
    const lc = new Contract(liquidatorAddr as string, LIQUIDATOR_ABI, rpc.provider);
    treasuryPercent = BigInt(await rpc.call(() => lc.treasuryPercentMantissa({ blockTag: head })));
    logInfo(ctx, 'venus', `Liquidator ${liquidatorAddr}, treasury percent ${treasuryPercent}`);
  } catch (e: any) { logWarn(ctx, 'venus', `cannot read Liquidator treasury percent (profit will be unknown): ${e?.shortMessage ?? e?.message}`); }
  const closeFactor = BigInt(await rpc.call(() => comptroller.closeFactorMantissa({ blockTag: head })));
  db.setEngine('venus', 'ok', `${markets.length} markets, closeFactor ${closeFactor}`);
  logInfo(ctx, 'venus', `${markets.length} listed markets`);

  // ---- price engine
  const priceRecs = await readPrices(ctx, markets, head);
  const prices = new Map<string, bigint | null>();
  let badPrices = 0;
  for (const [k, rec] of priceRecs) { const v = validatePrice(rec, nowSec(), cfg.simulation.maxPriceAgeSec); prices.set(k, v.ok ? rec.price : null); if (!v.ok) badPrices++; }
  db.setEngine('price', badPrices === 0 ? 'ok' : 'degraded', `${markets.length - badPrices}/${markets.length} prices valid`);
  const bnbPrice = prices.get(cfg.venus.bnbMarket.toLowerCase()) ?? null;
  const fee = await rpc.call(() => rpc.provider.getFeeData());
  const gasPriceWei: bigint | null = fee.gasPrice ?? null;

  const flashProviders = await loadFlashProviders(ctx, head);
  const sim = cfg.simulation;
  db.setMeta('dust_debt_usd', sim.dustDebtUsd.toString()); db.setMeta('min_list_profit_usd', sim.minListNetProfitUsd.toString());

  let checked = 0, liquidatable = 0, candidates = 0;
  let totalDebt = 0n, totalColl = 0n, gross = 0n, cost = 0n, net_ = 0n;
  const watchHf = cfg.scan.watchHealthFactor;

  await mapLimit(toCheck, cfg.scan.concurrency, async (account) => {
    try {
      const snap = await fetchAccount(ctx, account, byVToken, prices, head);
      if (snap.error) { db.markAccountChecked(account, head, 'error'); logWarn(ctx, 'scanner', `${account}: ${snap.error}`); return; }
      const ev = evaluateAccount(account, snap.positions, cfMap);
      checked++; totalDebt += ev.debtUsd; totalColl += ev.collateralUsd;
      db.replacePositions(account, head,
        snap.positions.filter((p) => p.vTokenBalance > 0n && p.price).map((p) => ({ vtoken: p.vToken, vTokenBalance: p.vTokenBalance, exchangeRate: p.exchangeRate, valueUsd: usdValue(vTokensToUnderlying(p.vTokenBalance, p.exchangeRate), p.price!) })),
        snap.positions.filter((p) => p.borrowBalance > 0n && p.price).map((p) => ({ vtoken: p.vToken, borrowBalance: p.borrowBalance, valueUsd: usdValue(p.borrowBalance, p.price!) })));
      const onChainLiquidatable = snap.onChain.shortfall > 0n;
      const mismatch = !ev.incomplete && ev.liquidatable !== onChainLiquidatable;
      const status = ev.incomplete ? 'incomplete' : onChainLiquidatable ? 'liquidatable' : ev.debtUsd === 0n ? 'nodebt' : ev.healthFactor !== null && ev.healthFactor < watchHf ? 'watch' : 'healthy';
      db.markAccountChecked(account, head, status);
      if (!onChainLiquidatable && !ev.liquidatable) return;
      liquidatable++;
      if (ev.incomplete) { db.insertSimulation(runId, account, 'skipped_incomplete', { reason: ev.incompleteReason }); return; }
      const verification = verifyShortfall(ev.debtUsd, ev.weightedCollateralUsd, snap.onChain.shortfall);
      const dust = ev.debtUsd < cfg.simulation.dustDebtUsd;
      if (verification.status === 'mismatch' && !dust) logWarn(ctx, 'analyzer', `${account}: local shortfall ${formatUsd(verification.localShortfallUsd)} vs Comptroller ${formatUsd(verification.onChainShortfallUsd)} (diff ${verification.diffBps} bps)`);

      // choose largest debt and largest collateral position
      const debts = snap.positions.filter((p) => p.borrowBalance > 0n && p.price).sort((a, b) => (usdValue(b.borrowBalance, b.price!) > usdValue(a.borrowBalance, a.price!) ? 1 : -1));
      const colls = snap.positions.filter((p) => p.vTokenBalance > 0n && p.price).sort((a, b) => (usdValue(vTokensToUnderlying(b.vTokenBalance, b.exchangeRate), b.price!) > usdValue(vTokensToUnderlying(a.vTokenBalance, a.exchangeRate), a.price!) ? 1 : -1));
      if (debts.length === 0 || colls.length === 0) return;
      const debt = debts[0], coll = colls[0];
      const dm = byVToken.get(debt.vToken.toLowerCase())!, cm = byVToken.get(coll.vToken.toLowerCase())!;
      const maxRepay = computeMaxRepay(debt.borrowBalance, closeFactor);
      const sz = await rpc.call(() => comptroller.liquidateCalculateSeizeTokens(debt.vToken, coll.vToken, maxRepay, { blockTag: head }));
      if (BigInt(sz[0]) !== 0n) { db.insertSimulation(runId, account, 'seize_calc_error', { code: String(sz[0]) }); return; }
      const capped = capRepayBySeizable(maxRepay, BigInt(sz[1]), coll.vTokenBalance);
      let seizeTokens = BigInt(sz[1]);
      if (capped.capped) {
        const s2 = await rpc.call(() => comptroller.liquidateCalculateSeizeTokens(debt.vToken, coll.vToken, capped.repay, { blockTag: head }));
        if (BigInt(s2[0]) !== 0n) { db.insertSimulation(runId, account, 'seize_calc_error', { code: String(s2[0]) }); return; }
        seizeTokens = BigInt(s2[1]);
      }
      const repay = capped.repay;
      const receivedTokens = dm.protocolSeizeShare === null && cm.protocolSeizeShare === null ? seizeTokens : liquidatorSeizeTokens(seizeTokens, cm.protocolSeizeShare ?? 0n);
      const repayUsd = usdValue(repay, debt.price!);
      const seizeUsd = usdValue(vTokensToUnderlying(receivedTokens, coll.exchangeRate), coll.price!);
      const sameAsset = (dm.underlying ?? 'BNB').toLowerCase() === (cm.underlying ?? 'BNB').toLowerCase();
      const flash = simulateFlashLoan(repay, dm.underlying, flashProviders, sim.assumedFlashLoanFeeBps);
      const assumptions = [`gas units assumed ${sim.assumedGasUnits}`];
      if (flash.feeAssumed) assumptions.push(`flash-loan fee assumed ${flash.feeBps} bps`);
      if (!sameAsset) assumptions.push(`swap fee assumed ${sim.assumedSwapFeeBps} bps`, `slippage assumed ${sim.assumedSlippageBps} bps`);
      if (treasuryPercent !== null) assumptions.push(`Liquidator treasury share modeled as ${treasuryPercent / 10n ** 14n} bps of the repaid value (formula to be confirmed against a real liquidation)`);
      if (cm.protocolSeizeShare === null) assumptions.push('protocol seize share unreadable: seized amount NOT reduced by it (profit may be overstated)');
      const profit = calculateProfit({
        repayValueUsd: repayUsd, seizeValueUsd: seizeUsd, sameAsset,
        flashFeeBps: flash.feeBps, swapFeeBps: sim.assumedSwapFeeBps, slippageBps: sim.assumedSlippageBps,
        gasUnits: sim.assumedGasUnits, gasPriceWei, nativePriceUsd: bnbPrice, assumptions,
        treasuryShareUsd: treasuryPercent === null ? null : applyMantissa(repayUsd, treasuryPercent),
      });
      // ---- shadow mode: ask the protocol itself (eth_call, no transaction, no key) whether this liquidation is allowed right now
      let shadow: ShadowResult = { status: 'skipped', code: null, liquidator: liquidatorAddr, block: head, detail: dust ? 'dust position' : 'Liquidator address unknown' };
      if (!dust && liquidatorAddr) {
        try {
          const code = BigInt(await rpc.call(() => comptroller.liquidateBorrowAllowed.staticCall(debt.vToken, coll.vToken, liquidatorAddr, account, repay, { blockTag: head })));
          shadow = { status: interpretShadow(code), code: code.toString(), liquidator: liquidatorAddr, block: head };
        } catch (e: any) {
          shadow = { status: 'error', code: null, liquidator: liquidatorAddr, block: head, detail: String(e?.shortMessage ?? e?.message ?? e).slice(0, 200) };
        }
      }
      const pv = validatePrice(priceRecs.get(debt.vToken.toLowerCase()), nowSec(), sim.maxPriceAgeSec);
      const pv2 = validatePrice(priceRecs.get(coll.vToken.toLowerCase()), nowSec(), sim.maxPriceAgeSec);
      const risk = analyzeRisk({
        incomplete: ev.incomplete, priceOk: pv.ok && pv2.ok, priceReason: pv.reason ?? pv2.reason, onChainMismatch: mismatch || verification.status === 'mismatch',
        repayCapped: repay < debt.borrowBalance, seizeCapped: capped.capped, profit, flash, minMarginBps: sim.minMarginBps, usedAssumptions: assumptions.length > 0, dust, shadow: shadow.status,
      });
      candidates++; gross += profit.grossProfitUsd; if (profit.totalCostUsd !== null) cost += profit.totalCostUsd; if (profit.netProfitUsd !== null) net_ += profit.netProfitUsd;
      db.upsertCandidate({
        run_id: runId, account: account.toLowerCase(), collateral_vtoken: coll.vToken.toLowerCase(), debt_vtoken: debt.vToken.toLowerCase(),
        collateral_symbol: cm.underlyingSymbol, debt_symbol: dm.underlyingSymbol, collateral_usd: ev.collateralUsd.toString(), debt_usd: ev.debtUsd.toString(),
        health_factor: ev.healthFactor?.toString() ?? null, repay_amount: repay.toString(), repay_usd: repayUsd.toString(), seize_usd: seizeUsd.toString(),
        gross_profit_usd: profit.grossProfitUsd.toString(), est_cost_usd: profit.totalCostUsd?.toString() ?? null, net_profit_usd: profit.netProfitUsd?.toString() ?? null,
        risk_level: risk.level, risk_reasons: JSON.stringify(risk.reasons), status: 'active', block: head, checked_at: nowSec(),
      });
      db.insertSimulation(runId, account, profit.status, { profit, flash, risk, assumptions, verification, shadow, liquidationIncentiveNote: 'seize amount from Comptroller.liquidateCalculateSeizeTokens' });
    } catch (e: any) {
      logError(ctx, 'scanner', `${account}: ${e?.shortMessage ?? e?.message ?? e}`);
    }
  });

  db.resolveOldCandidates(runId);
  db.setEngine('analyzer', 'ok', `${liquidatable} liquidatable accounts`);
  db.setEngine('simulator', flashProviders.length ? 'ok' : 'degraded', flashProviders.length ? 'providers configured' : 'no flash-loan provider data: fees assumed');
  db.setEngine('risk', 'ok', `${candidates} candidates rated`);
  db.insertSnapshot({ runId, block: head, accountsChecked: checked, liquidatable, candidates, totalDebtUsd: totalDebt, totalCollateralUsd: totalColl, gross, cost, net: net_, durationMs: Date.now() - t0 });
  logInfo(ctx, 'scanner', `done: checked ${checked}, liquidatable ${liquidatable}, candidates ${candidates}, debt $${formatUsd(totalDebt)}, simulated net $${formatUsd(net_)}`);
  if (discoveryError && toCheck.length === 0) throw new LogsUnsupportedError(discoveryError);
  return { block: head, accountsChecked: checked, liquidatable, candidates, netProfitUsd: net_ };
}
