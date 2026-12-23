import { describe, expect, it } from "vitest";

import { DRIFT, settle, wrapOffset } from "@/lib/strip-motion";

describe("wrapOffset", () => {
  it("loops in both directions", () => {
    expect(wrapOffset(-30, 100)).toBe(-30);
    expect(wrapOffset(-130, 100)).toBe(-30);
    expect(wrapOffset(30, 100)).toBe(-70);
    expect(wrapOffset(-1030, 100)).toBe(-30);
  });

  it("stays put before the photos have a width", () => {
    expect(wrapOffset(-30, 0)).toBe(0);
  });
});

describe("settle", () => {
  it("slows a flick back to the drift, from either direction", () => {
    expect(settle(900, 0.1, DRIFT)).toBeLessThan(900);
    expect(settle(900, 5, DRIFT)).toBeCloseTo(DRIFT, 1);
    expect(settle(-900, 5, DRIFT)).toBeCloseTo(DRIFT, 1);
  });
});
