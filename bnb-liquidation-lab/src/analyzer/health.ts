export type HealthStatus =
  | "NO_DEBT"
  | "CRITICAL_INDICATOR"
  | "WARNING_INDICATOR"
  | "HEALTHY_INDICATOR";

function validateNonNegative(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be finite and non-negative.`);
  }
}

export function indicativeCollateralRatio(
  collateralValueUsd: number,
  debtValueUsd: number
): number | null {
  validateNonNegative("Collateral", collateralValueUsd);
  validateNonNegative("Debt", debtValueUsd);

  return debtValueUsd === 0
    ? null
    : collateralValueUsd / debtValueUsd;
}

export function indicativeHealthFactor(
  collateralValueUsd: number,
  debtValueUsd: number,
  assumedLiquidationThreshold: number
): number | null {
  validateNonNegative("Collateral", collateralValueUsd);
  validateNonNegative("Debt", debtValueUsd);

  if (
    !Number.isFinite(assumedLiquidationThreshold) ||
    assumedLiquidationThreshold < 0 ||
    assumedLiquidationThreshold > 1
  ) {
    throw new Error("Threshold must be between 0 and 1.");
  }

  if (debtValueUsd === 0) return null;

  return (
    collateralValueUsd *
    assumedLiquidationThreshold /
    debtValueUsd
  );
}

export function classifyIndicativeHealth(
  healthFactor: number | null
): HealthStatus {
  if (healthFactor === null) return "NO_DEBT";
  if (!Number.isFinite(healthFactor) || healthFactor < 0) {
    throw new Error("Invalid health factor.");
  }

  if (healthFactor < 1) return "CRITICAL_INDICATOR";
  if (healthFactor < 1.2) return "WARNING_INDICATOR";

  return "HEALTHY_INDICATOR";
}
