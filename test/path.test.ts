import { describe, expect, it } from "vitest";

import { parsePath, pathBounds, pathToString } from "../src/index.js";

describe("path", () => {
  it("absolutizes relative and shorthand commands", () => {
    expect(pathToString(parsePath("m10 10 h20 v20 h-20 z"))).toBe("M 10 10 L 30 10 L 30 30 L 10 30 Z");
    expect(parsePath("M0 0 S 10 10 20 0")[1]).toEqual({ c: "C", v: [0, 0, 10, 10, 20, 0] });
  });

  it("reads compact arc flags", () => {
    expect(parsePath("M0 0a5 5 0 1010 0")[1]).toEqual({ c: "A", v: [5, 5, 0, 1, 0, 10, 0] });
  });

  it("measures curves and arcs", () => {
    const circle = pathBounds(parsePath("M 0 50 A 50 50 0 1 1 100 50 A 50 50 0 1 1 0 50 Z"));
    expect(circle.width).toBeCloseTo(100, 0);
    expect(circle.height).toBeCloseTo(100, 0);
    expect(pathBounds(parsePath("M0 0 Q 50 100 100 0")).height).toBeCloseTo(50, 5);
  });

  it("explains bad input", () => {
    expect(() => parsePath("10 10")).toThrow(/must start with a command/);
    expect(() => parsePath("M 1")).toThrow(/expects a multiple of 2/);
  });
});
