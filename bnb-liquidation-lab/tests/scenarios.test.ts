import { describe, it, expect } from "vitest";
import { simulatePriceScenarios } from "../src/simulator/scenarios.js";

describe("Price scenario simulator", () => {
  const input = {
    collateralValueUsd: 1000,
    debtValueUsd: 500,
    assumedLiquidationThreshold: 0.8,
    priceChangesPercent: [-30, -10, 0, 10]
  };

  it("calculates different price scenarios", () => {
    const results = simulatePriceScenarios(input);

    expect(results).toHaveLength(4);
    expect(results[0].simulatedCollateralUsd).toBe(700);
    expect(results[2].simulatedCollateralUsd).toBe(1000);
    expect(results[3].simulatedCollateralUsd).toBe(1100);
  });

  it("rejects a price decrease of 100 percent", () => {
    expect(() =>
      simulatePriceScenarios({
        ...input,
        priceChangesPercent: [-100]
      })
    ).toThrow();
  });

  it("rejects empty scenarios", () => {
    expect(() =>
      simulatePriceScenarios({
        ...input,
        priceChangesPercent: []
      })
    ).toThrow();
  });
});
