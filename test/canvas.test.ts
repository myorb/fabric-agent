import * as fabric from "fabric/node";
import { describe, expect, it } from "vitest";

import { bindCanvas, registerIdProperty, renderToDataURL } from "../src/canvas.js";
import { fromFabricJSON, parseDesign, toFabricJSON } from "../src/index.js";

registerIdProperty(fabric);

const design = parseDesign({
  artboard: { width: 800, height: 600, background: { type: "linear", angle: 180, stops: [{ offset: 0, color: "#0f172a" }, { offset: 1, color: "#1e293b" }] } },
  elements: [
    { id: "card", kind: "rect", x: 40, y: 40, width: 720, height: 520, fill: "#ffffff", cornerRadius: 24 },
    { id: "title", kind: "text", x: 80, y: 80, width: 640, text: "Launch week", fontSize: 72, fontWeight: 800, color: "#0f172a" },
    { id: "rule", kind: "line", x1: 80, y1: 200, x2: 720, y2: 200, stroke: "#e2e8f0", strokeWidth: 2 },
  ],
});

describe("canvas JSON round trip", () => {
  it("survives loadFromJSON / toJSON with a background artboard", async () => {
    const canvas = new fabric.StaticCanvas(undefined, { width: 800, height: 600 });
    await canvas.loadFromJSON(toFabricJSON(design));
    const back = fromFabricJSON(canvas.toJSON(), { width: 800, height: 600 });
    expect(back.elements.map((e) => e.id)).toEqual(["card", "title", "rule"]);
    expect(back.artboard.background).toMatchObject({ type: "linear", angle: 180 });
    const title = back.elements[1]!;
    expect(title).toMatchObject({ kind: "text", x: 80, y: 80, width: 640, text: "Launch week" });
  });

  it("supports an offset artboard rect (editor-style 'clip')", async () => {
    const json = toFabricJSON(design, { artboard: { mode: "rect", name: "clip", left: 120, top: 60 } });
    expect(json.objects[0]).toMatchObject({ name: "clip", left: 120, top: 60, width: 800 });
    expect(json.objects[1]).toMatchObject({ id: "card", left: 160, top: 100 });
    const canvas = new fabric.StaticCanvas(undefined, { width: 1200, height: 800 });
    await canvas.loadFromJSON(json);
    const back = fromFabricJSON(canvas.toJSON());
    expect(back.artboard).toMatchObject({ width: 800, height: 600 });
    expect(back.elements[0]).toMatchObject({ id: "card", x: 40, y: 40 });
    // and it writes back to the same place
    expect(toFabricJSON(back).objects[1]).toMatchObject({ left: 160, top: 100 });
  });

  it("keeps unknown objects as raw and moves them", async () => {
    const group = new fabric.Group([new fabric.Rect({ width: 50, height: 50, left: 0, top: 0 })], { left: 300, top: 300 });
    const canvas = new fabric.StaticCanvas(undefined, { width: 800, height: 600 });
    canvas.add(group);
    const doc = fromFabricJSON(canvas.toJSON(), { width: 800, height: 600 });
    const raw = doc.elements[0]!;
    if (raw.kind !== "raw") throw new Error("expected raw");
    const moved = toFabricJSON({ ...doc, elements: [{ ...raw, x: raw.x + 10 }] });
    expect((moved.objects[0] as { left: number }).left).toBeCloseTo((canvas.toJSON().objects[0] as { left: number }).left + 10, 1);
  });
});

describe("bindCanvas", () => {
  it("applies operations to a live canvas, replacing only changed objects", async () => {
    const canvas = new fabric.StaticCanvas(undefined, { width: 800, height: 600 });
    const binding = bindCanvas(canvas, { fabric, width: 800, height: 600 });
    await binding.load(design);
    const [card, title] = canvas.getObjects();

    const result = await binding.apply([{ op: "update", id: "title", set: { text: "Launch day", color: "#2563eb" } }]);
    expect(result.ok).toBe(true);
    const objs = canvas.getObjects();
    expect(objs[0]).toBe(card); // untouched object kept
    expect(objs[1]).not.toBe(title);
    expect((objs[1] as fabric.Textbox).text).toBe("Launch day");
    expect(binding.read().elements.map((e) => e.id)).toEqual(["card", "title", "rule"]);
  });

  it("gives agents tools that see user edits", async () => {
    const canvas = new fabric.StaticCanvas(undefined, { width: 800, height: 600 });
    const binding = bindCanvas(canvas, { fabric, width: 800, height: 600 });
    await binding.load(design);
    const tools = binding.tools();
    canvas.getObjects()[0]!.set({ left: 0 }); // the user drags the card
    const out = await tools.execute("design_read", {});
    expect(out.text).toContain("[card] rect at (0, 40)");
    const edit = await tools.execute("design_edit", { operations: [{ op: "align", ids: ["card"], edge: "center" }] });
    expect(edit.isError).toBeFalsy();
    expect(canvas.getObjects()[0]!.getCenterPoint().x).toBeCloseTo(400, 0);
  });
});

describe("render", () => {
  it("renders a PNG with fabric/node", async () => {
    const url = await renderToDataURL(design, { fabric });
    expect(url.startsWith("data:image/png;base64,")).toBe(true);
    expect(url.length).toBeGreaterThan(1000);
  });
});
