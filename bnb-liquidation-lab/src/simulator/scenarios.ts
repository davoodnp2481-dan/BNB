import {
  indicativeCollateralRatio,
  indicativeHealthFactor,
  classifyIndicativeHealth
} from "../analyzer/health.js";

export interface ScenarioInput {
  collateralValueUsd: number;
  debtValueUsd: number;
  assumedLiquidationThreshold: number;
  priceChangesPercent: number[];
}

export interface ScenarioResult {
  priceChangePercent: number;
  simulatedCollateralUsd: number;
  debtValueUsd: number;
  collateralRatio: number | null;
  indicativeHealthFactor: number | null;
  status: string;
}

export function simulatePriceScenarios(
  input: ScenarioInput
): ScenarioResult[] {
  const {
    collateralValueUsd,
    debtValueUsd,
    assumedLiquidationThreshold,
    priceChangesPercent
  } = input;

  if (
    !Array.isArray(priceChangesPercent) ||
    priceChangesPercent.length === 0
  ) {
    throw new Error("At least one price scenario is required.");
  }

  if (
    !Number.isFinite(collateralValueUsd) ||
    collateralValueUsd < 0 ||
    !Number.isFinite(debtValueUsd) ||
    debtValueUsd < 0
  ) {
    throw new Error("Invalid collateral or debt value.");
  }

  return priceChangesPercent.map(change => {
    if (
      !Number.isFinite(change) ||
      change <= -100
    ) {
      throw new Error("Price change must be finite and greater than -100%.");
    }

    const simulatedCollateralUsd =
      collateralValueUsd * (1 + change / 100);

    const ratio = indicativeCollateralRatio(
      simulatedCollateralUsd,
      debtValueUsd
    );

    const healthFactor = indicativeHealthFactor(
      simulatedCollateralUsd,
      debtValueUsd,
      assumedLiquidationThreshold
    );

    return {
      priceChangePercent: change,
      simulatedCollateralUsd,
      debtValueUsd,
      collateralRatio: ratio,
      indicativeHealthFactor: healthFactor,
      status: classifyIndicativeHealth(healthFactor)
    };
  });
}
