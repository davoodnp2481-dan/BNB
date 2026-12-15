export interface MarketMeta {
  vToken: string; symbol: string; underlying: string | null; underlyingSymbol: string; decimals: number;
  collateralFactor: bigint; liquidationThreshold: bigint; protocolSeizeShare: bigint | null;
}
export interface AssetPosition { vToken: string; vTokenBalance: bigint; borrowBalance: bigint; exchangeRate: bigint; price: bigint | null }
export interface AccountEvaluation {
  account: string; collateralUsd: bigint; weightedCollateralUsd: bigint; debtUsd: bigint;
  healthFactor: bigint | null; liquidatable: boolean; incomplete: boolean; incompleteReason: string | null;
}
export type RiskLevel = 'low' | 'medium' | 'high' | 'critical';
