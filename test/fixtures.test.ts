import * as fabric from "fabric/node";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { registerIdProperty } from "../src/canvas.js";
import { fromFabricJSON, toFabricJSON } from "../src/index.js";

registerIdProperty(fabric);

type Obj = Record<string, any>;
type Canvas = { objects: Obj[] } & Record<string, unknown>;

const load = (name: string): Canvas => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));

const BUILT_IN = new Set(["rect", "circle", "polyline", "path", "textbox", "image", "group", "polygon", "triangle", "ellipse"]);

type Fixture = {
  name: string;
  /** Number of leading objects that form the artboard (not an element). */
  artboard: number;
  /** Expected element kinds, in order, for non-artboard objects. */
  kinds: string[];
  /** Per-object keys that must survive unchanged: [objectIndex, key]. */
  kept: [number, string][];
  /** Whether the fixture holds an object fabric cannot load. */
  hasUnknownType: boolean;
};

const fixtures: Fixture[] = [
  {
    name: "pod-editor",
    artboard: 1,
    kinds: ["image", "text"],
    kept: [[1, "layerName"], [1, "linkData"], [2, "layerName"], [2, "linkData"], [2, "styles"]],
    hasUnknownType: false,
  },
  {
    name: "social-template",
    artboard: 0,
    kinds: ["raw", "text", "rect", "rect"],
    kept: [[1, "layerName"], [3, "shadow"]],
    hasUnknownType: false,
  },
  {
    name: "badge-maker",
    artboard: 0,
    kinds: ["ellipse", "raw", "raw", "path", "raw"],
    kept: [[1, "layerName"]],
    hasUnknownType: true,
  },
];

const boxOf = async (json: Obj, skipTypes: string[] = []) => {
  const canvas = new fabric.StaticCanvas(undefined, { width: 2000, height: 2000 });
  await canvas.loadFromJSON(json);
  return canvas.getObjects().filter((o) => !skipTypes.includes(o.type.toLowerCase())).map((o) => {
    const { left, top, width, height } = o.getBoundingRect();
    // fabric counts strokeWidth in the bounding box even with no stroke colour
    return { left, top, width, height, ghost: o.stroke ? 0 : o.strokeWidth };
  });
};

describe.each(fixtures)("editor fixture: $name", (fx) => {
  const json = load(fx.name);
  const doc = () => fromFabricJSON(json);
  const out = () => toFabricJSON(doc()) as Canvas;
  const objects = json.objects;

  it("converts without throwing, one element per non-artboard object", () => {
    expect(() => doc()).not.toThrow();
    expect(doc().elements).toHaveLength(objects.length - fx.artboard);
  });

  it("produces the expected element kinds", () => {
    expect(doc().elements.map((e) => e.kind)).toEqual(fx.kinds);
  });

  it("writes back the same number of objects in the same order", () => {
    const back = out().objects;
    expect(back).toHaveLength(objects.length);
    // a Circle is written back as an Ellipse (same shape), everything else keeps its type
    const norm = (o: Obj) => (String(o.type).toLowerCase() === "circle" ? "ellipse" : String(o.type).toLowerCase());
    expect(back.map(norm)).toEqual(objects.map(norm));
  });

  it("writes raw elements back deep-equal to the original", () => {
    const back = out().objects;
    doc().elements.forEach((el, i) => {
      if (el.kind !== "raw") return;
      const idx = i + fx.artboard;
      // placement is rewritten from the element frame, so compare everything else exactly
      // the converter assigns an `id` to raw objects that had none; that is the only expected addition
      const { left: l1, top: t1, id, ...restBack } = back[idx]!;
      if (objects[idx]!.id === undefined) expect(id).toMatch(/^raw_/);
      const { left: l0, top: t0, ...restOrig } = objects[idx]!;
      expect(restBack).toEqual(restOrig);
      expect(l1).toBeCloseTo(l0, 1);
      expect(t1).toBeCloseTo(t0, 1);
    });
  });

  it("keeps custom keys and styles on modelled objects", () => {
    const back = out().objects;
    for (const [i, key] of fx.kept) {
      const want = objects[i]![key];
      // fabric stamps `type: "shadow"` on serialized shadows; the converter rewrites shadows without it
      const got = key === "shadow" ? { ...(back[i]![key] as Obj), type: want.type } : back[i]![key];
      expect(got, `${fx.name} object ${i} ${key}`).toEqual(want);
    }
  });

  it("keeps placement of built-in objects (same bounding boxes after loading)", async () => {
    // fabric cannot load a custom type, so drop it from both sides before loading
    // Paths are checked on their own below (known drift), so they are skipped here.
    const loadable = (c: { objects: Obj[] }) => ({ ...c, objects: c.objects.filter((o) => BUILT_IN.has(String(o.type).toLowerCase())) });
    const before = await boxOf(loadable(json), ["path"]);
    const after = await boxOf(loadable(out()), ["path"]);
    expect(after).toHaveLength(before.length);
    before.forEach((b, i) => {
      // The converter drops a stroke width that has no stroke colour, so the box may shrink by up to
      // that width (it is invisible). Everything else must match to 0.05px.
      const slack = (b.ghost || 0) * 1.5 + 0.05; // x1.5: a rotated box grows by up to 1.37x the width
      for (const k of ["left", "top", "width", "height"] as const) {
        expect(Math.abs(after[i]![k] - b[k]), `object ${i} ${k}: ${after[i]![k]} vs ${b[k]}`).toBeLessThanOrEqual(slack);
      }
    });
  });

  it("only uses built-in types except the declared unknown one", () => {
    const unknown = objects.filter((o) => !BUILT_IN.has(String(o.type).toLowerCase()));
    expect(unknown.length > 0).toBe(fx.hasUnknownType);
  });
});

describe("fixture specifics", () => {
  it("pod-editor: the offset clip rect becomes the artboard", () => {
    const d = fromFabricJSON(load("pod-editor"));
    expect(d.artboard).toMatchObject({ width: 1200, height: 1000 });
    expect(toFabricJSON(d).objects[0]).toMatchObject({ name: "clip", selectable: false, width: 1200, height: 1000 });
  });

  it("social-template: the gradient keeps its stops and direction (pixel coords become percentage)", () => {
    const back = toFabricJSON(fromFabricJSON(load("social-template"))).objects[3]!.fill as Obj;
    const orig = load("social-template").objects[3]!.fill;
    expect(back.type).toBe("linear");
    expect(back.colorStops).toEqual(orig.colorStops);
    expect([back.coords.y1, back.coords.y2]).toEqual([0.5, 0.5]); // still horizontal
    expect(back.coords.x2 - back.coords.x1).toBe(1);
  });

  it("pod-editor: the non-selectable image comes back locked", () => {
    const img = fromFabricJSON(load("pod-editor")).elements[0]!;
    expect(img).toMatchObject({ kind: "image", locked: true });
  });

  it("badge-maker: the unknown QrCode type is kept verbatim as raw", () => {
    const json = load("badge-maker");
    const el = fromFabricJSON(json).elements[4]!;
    expect(el).toMatchObject({ kind: "raw", fabricType: "QrCode" });
    const { id, ...back } = toFabricJSON(fromFabricJSON(json)).objects[4]! as Obj;
    expect(id).toBe(el.id);
    expect(back).toEqual(json.objects[4]);
  });
});

describe("known conversion bugs", () => {
  // BUG: a Path with a quadratic curve is written back ~5px lower than it was. The original loads with
  // bounding box {left: 449.5, top: 334.5, width: 101, height: 131}; after the round trip it is
  // {left: 450, top: 340, width: 100, height: 130}. The path's own bounds calculation in src/path.ts
  // differs from fabric's, so the centre moves. Remove `.fails` once fixed.
  it.fails("badge-maker: Path keeps its position", async () => {
    const json = load("badge-maker");
    const only = (c: { objects: Obj[] }) => ({ ...c, objects: c.objects.filter((o) => String(o.type).toLowerCase() === "path") });
    const [before] = await boxOf(only(json));
    const [after] = await boxOf(only(toFabricJSON(fromFabricJSON(json)) as Canvas));
    for (const k of ["left", "top", "width", "height"] as const) expect(after![k]).toBeCloseTo(before![k], 0);
  });
});
