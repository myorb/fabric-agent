import * as fabric from "fabric/node";
import { describe, expect, it } from "vitest";

import { elementFromFabric, elementToFabric, parseDesign, parsePath, pathBounds, type Element, type ElementInput } from "../src/index.js";

const el = (input: ElementInput): Element => parseDesign({ artboard: { width: 1000, height: 1000 }, elements: [{ id: "a", ...input }] }).elements[0]!;

const enliven = async (e: Element) => {
  const [obj] = (await fabric.util.enlivenObjects([elementToFabric(e)])) as fabric.FabricObject[];
  return obj!;
};

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const close = (a: number, b: number, tol = 0.6) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

describe("element → fabric placement (checked against real fabric)", () => {
  const cases: [string, ElementInput, { cx: number; cy: number }][] = [
    ["rect", { kind: "rect", x: 100, y: 50, width: 200, height: 80, fill: "#f00" }, { cx: 200, cy: 90 }],
    ["rotated stroked rect", { kind: "rect", x: 100, y: 50, width: 200, height: 80, rotation: 30, stroke: "#000", strokeWidth: 10 }, { cx: 200, cy: 90 }],
    ["ellipse", { kind: "ellipse", x: 10, y: 20, width: 100, height: 50, rotation: -45 }, { cx: 60, cy: 45 }],
    ["triangle", { kind: "triangle", x: 0, y: 0, width: 60, height: 40, rotation: 90 }, { cx: 30, cy: 20 }],
    ["path with viewBox", { kind: "path", x: 500, y: 100, width: 200, height: 200, d: "M0 0 L100 0 L100 100 Z", viewBox: [100, 100] }, { cx: 600, cy: 200 }],
    ["image cover", { kind: "image", x: 40, y: 40, width: 300, height: 200, src: PNG, naturalWidth: 1200, naturalHeight: 1200, rotation: 10 }, { cx: 190, cy: 140 }],
  ];

  for (const [name, input, expected] of cases) {
    it(`${name} lands centered where the design says`, async () => {
      const obj = await enliven(el(input));
      const c = obj.getCenterPoint();
      close(c.x, expected.cx);
      close(c.y, expected.cy);
      close(obj.angle, (input as { rotation?: number }).rotation ?? 0);
    });
  }

  it("star vertices land where the box says, rotated about its center", async () => {
    const obj = (await enliven(el({ kind: "star", x: 300, y: 300, width: 100, height: 100, rotation: 90 }))) as fabric.Polygon;
    const m = obj.calcTransformMatrix();
    const top = fabric.util.transformPoint(new fabric.Point(obj.points[0]!).subtract(obj.pathOffset), m);
    // the top spike (350, 300) turned 90° clockwise about (350, 350) is (400, 350)
    close(top.x, 400);
    close(top.y, 350);
  });

  it("rect keeps its geometric size, stroke straddling the edge", async () => {
    const obj = await enliven(el({ kind: "rect", x: 0, y: 0, width: 100, height: 40, stroke: "#000", strokeWidth: 4 }));
    const r = obj.getBoundingRect();
    close(r.left, -2);
    close(r.width, 104);
  });

  it("line endpoints survive", async () => {
    const obj = (await enliven(el({ kind: "line", x1: 10, y1: 200, x2: 310, y2: 50, strokeWidth: 4 }))) as fabric.Line;
    const pts = obj.calcLinePoints();
    const c = obj.getCenterPoint();
    close(c.x + pts.x1, 10);
    close(c.y + pts.y1, 200);
    close(c.x + pts.x2, 310);
    close(c.y + pts.y2, 50);
  });

  it("text top-left and wrap width match", async () => {
    const obj = (await enliven(el({ kind: "text", x: 80, y: 120, width: 400, text: "Summer sale", fontSize: 64 }))) as fabric.Textbox;
    close(obj.left, 80);
    close(obj.top, 120);
    close(obj.width, 400);
  });
});

describe("round trip element → fabric → element", () => {
  const inputs: ElementInput[] = [
    { kind: "rect", x: 100, y: 50, width: 200, height: 80, rotation: 30, cornerRadius: 12, fill: { type: "linear", angle: 90, stops: [{ offset: 0, color: "#ff0000" }, { offset: 1, color: "#0000ff" }] } },
    { kind: "ellipse", x: 10, y: 20, width: 100, height: 50, stroke: "#123456", strokeWidth: 3, opacity: 0.5 },
    { kind: "polygon", x: 50, y: 60, width: 100, height: 100, points: [[0, 0], [100, 20], [40, 100]], rotation: 20 },
    { kind: "path", x: 500, y: 100, width: 120, height: 80, d: "M 0 0 C 40 -20 80 100 120 80 L 0 80 Z" },
    { kind: "line", x1: 10, y1: 20, x2: 300, y2: 220, stroke: "#333", strokeWidth: 6 },
    { kind: "text", x: 80, y: 120, width: 400, text: "Hello there", fontSize: 48, fontWeight: 700, align: "center", color: "#fafafa", rotation: 0 },
    { kind: "image", x: 40, y: 40, width: 300, height: 200, src: PNG, crop: { x: 100, y: 0, width: 600, height: 400 } },
  ];

  for (const input of inputs) {
    it(`${input.kind}`, async () => {
      const before = el(input);
      const obj = await enliven(before);
      const after = elementFromFabric(obj.toObject(["id"]) as Record<string, unknown>, "a");
      expect(after.kind).toBe(before.kind);
      for (const key of ["x", "y", "width", "height", "x1", "y1", "x2", "y2", "rotation", "opacity", "cornerRadius", "fontSize", "strokeWidth"] as const) {
        const a = (before as Record<string, unknown>)[key];
        const b = (after as Record<string, unknown>)[key];
        const frameOnly = (before.kind === "text" && key === "height") || before.kind === "path";
        if (typeof a === "number" && !frameOnly) close(b as number, a, 1);
      }
      if (before.kind === "path" && after.kind === "path") {
        // d is drawn in the box's frame; after import the box hugs the geometry. Compare absolute bounds.
        const abs = (p: typeof before) => {
          const b = pathBounds(parsePath(p.d));
          return { x: p.x + b.x, y: p.y + b.y, w: b.width, h: b.height };
        };
        const [x, y] = [abs(before), abs(after)];
        close(y.x, x.x, 1);
        close(y.y, x.y, 1);
        close(y.w, x.w, 1);
        close(y.h, x.h, 1);
      }
      if (before.kind === "rect" && after.kind === "rect") expect(after.fill).toMatchObject({ type: "linear", angle: 90 });
      if (before.kind === "polygon" && after.kind === "polygon") {
        after.points.forEach(([x, y], i) => {
          close(x, before.points[i]![0], 1);
          close(y, before.points[i]![1], 1);
        });
      }
    });
  }
});
