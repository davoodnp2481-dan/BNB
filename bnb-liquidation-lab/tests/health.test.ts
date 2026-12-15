import { describe, it, expect } from "vitest";

import {
  indicativeCollateralRatio,
  indicativeHealthFactor,
  classifyIndicativeHealth
} from "../src/analyzer/health.js";

describe("Health analyzer", () => {
  it("calculates collateral ratio", () => {
    expect(indicativeCollateralRatio(150, 100)).toBe(1.5);
  });

  it("handles zero debt", () => {
    expect(indicativeCollateralRatio(150, 0)).toBeNull();
  });

  it("calculates indicative health factor", () => {
    expect(indicativeHealthFactor(150, 100, 0.8)).toBeCloseTo(1.2);
  });

  it("rejects invalid threshold", () => {
    expect(() => indicativeHealthFactor(150, 100, 1.5)).toThrow();
  });

  it("classifies health indicators", () => {
    expect(classifyIndicativeHealth(0.9)).toBe("CRITICAL_INDICATOR");
    expect(classifyIndicativeHealth(1.1)).toBe("WARNING_INDICATOR");
    expect(classifyIndicativeHealth(1.5)).toBe("HEALTHY_INDICATOR");
    expect(classifyIndicativeHealth(null)).toBe("NO_DEBT");
  });
});
