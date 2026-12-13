import { describe, expect, it } from "vitest";

import { lintDesign, parseDesign } from "../src/index.js";

const codes = (input: unknown) => lintDesign(parseDesign(input)).map((i) => `${i.code}:${i.ids.join(",")}`);

describe("lintDesign", () => {
  it("flags low contrast against the shape behind the text", () => {
    expect(
      codes({
        artboard: { width: 1000, height: 1000, background: "#ffffff" },
        elements: [
          { id: "panel", kind: "rect", x: 0, y: 0, width: 1000, height: 500, fill: "#1f2937" },
          { id: "dark-on-dark", kind: "text", x: 50, y: 50, width: 600, text: "Hidden", fontSize: 48, color: "#374151" },
          { id: "light-on-dark", kind: "text", x: 50, y: 200, width: 600, text: "Visible", fontSize: 48, color: "#f9fafb" },
          { id: "white-on-white", kind: "text", x: 50, y: 700, width: 600, text: "Ghost", fontSize: 48, color: "#fafafa" },
        ],
      }),
    ).toEqual(["low-contrast:dark-on-dark", "low-contrast:white-on-white"]);
  });

  it("flags off-artboard, clipped, overlapping, tiny and overflowing text", () => {
    const result = codes({
      artboard: { width: 1000, height: 1000 },
      elements: [
        { id: "gone", kind: "rect", x: 2000, y: 0, width: 10, height: 10 },
        { id: "clipped", kind: "text", x: 900, y: 10, width: 400, text: "Edge", fontSize: 40 },
        { id: "t1", kind: "text", x: 100, y: 400, width: 500, text: "First", fontSize: 60 },
        { id: "t2", kind: "text", x: 120, y: 410, width: 500, text: "Second", fontSize: 60 },
        { id: "tiny", kind: "text", x: 100, y: 800, width: 500, text: "fine print", fontSize: 9 },
        { id: "wide", kind: "text", x: 100, y: 900, width: 100, text: "Supercalifragilistic", fontSize: 40 },
      ],
    });
    expect(result).toEqual(
      expect.arrayContaining(["off-artboard:gone", "text-clipped:clipped", "text-overlap:t1,t2", "small-text:tiny", "word-too-wide:wide"]),
    );
  });

  it("is quiet on a clean layout", () => {
    expect(
      codes({
        artboard: { width: 1080, height: 1080, background: "#0f172a" },
        elements: [
          { id: "title", kind: "text", x: 80, y: 120, width: 920, text: "Summer Sale", fontSize: 96, fontWeight: 800, color: "#ffffff" },
          { id: "cta", kind: "rect", x: 80, y: 880, width: 360, height: 96, fill: "#f97316", cornerRadius: 48 },
          { id: "cta-label", kind: "text", x: 80, y: 906, width: 360, text: "Shop now", fontSize: 36, align: "center", color: "#111827" },
        ],
      }),
    ).toEqual([]);
  });
});
