import { describe, expect, it } from "vitest";

import { applyOps, createDesign, elementBounds, type DesignDoc } from "../src/index.js";

const base = (): DesignDoc => {
  const r = applyOps(createDesign(1000, 800), [
    { op: "add", element: { id: "bg", kind: "rect", x: 0, y: 0, width: 1000, height: 800, fill: "#111827" } },
    { op: "add", element: { id: "title", kind: "text", x: 100, y: 100, width: 600, text: "Hello", fontSize: 64, color: "#fff" } },
    { op: "add", element: { id: "a", kind: "rect", x: 100, y: 500, width: 100, height: 100 } },
    { op: "add", element: { id: "b", kind: "rect", x: 300, y: 520, width: 100, height: 100 } },
    { op: "add", element: { id: "c", kind: "rect", x: 800, y: 540, width: 100, height: 100 } },
  ]);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.doc;
};

describe("applyOps", () => {
  it("adds with generated ids and fills defaults", () => {
    const r = applyOps(createDesign(100, 100), [{ op: "add", element: { kind: "ellipse", x: 0, y: 0, width: 10, height: 10 } }]);
    expect(r.ok && r.doc.elements[0]).toMatchObject({ id: "ellipse_1", rotation: 0, opacity: 1, fill: "#d4d4d8" });
  });

  it("is atomic and names the failing op", () => {
    const doc = base();
    const r = applyOps(doc, [
      { op: "update", id: "title", set: { text: "Changed" } },
      { op: "update", id: "nope", set: { x: 1 } },
    ]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors[0]).toMatchObject({ index: 1, op: "update" });
    expect(r.errors[0]!.message).toContain("Existing ids: bg, title, a, b, c");
    expect(r.doc).toBe(doc);
    expect(doc.elements[1]).toMatchObject({ text: "Hello" });
  });

  it("maps common aliases and rejects unknown keys with the allowed list", () => {
    const r = applyOps(base(), [{ op: "update", id: "title", set: { fill: "#f00", textAlign: "center" } }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.doc.elements[1]).toMatchObject({ color: "#f00", align: "center" });
    expect(r.notes.join(" ")).toContain('"fill" was read as "color"');

    const bad = applyOps(base(), [{ op: "update", id: "title", set: { glitter: true } }]);
    expect(!bad.ok && bad.errors[0]!.message).toMatch(/Unknown property "glitter" for text\. Allowed: .*fontSize/);

    const addBad = applyOps(base(), [{ op: "add", element: { kind: "rect", x: 0, y: 0, width: 1, height: 1, sparkle: 1 } as never }]);
    expect(addBad.ok).toBe(false);
  });

  it("validates values", () => {
    const r = applyOps(base(), [{ op: "update", id: "a", set: { width: -5 } }]);
    expect(!r.ok && r.errors[0]!.message).toMatch(/width/);
  });

  it("aligns and distributes by visible bounds", () => {
    const r = applyOps(base(), [
      { op: "align", ids: ["a", "b", "c"], edge: "top" },
      { op: "distribute", ids: ["a", "b", "c"], axis: "horizontal" },
      { op: "align", ids: ["title"], edge: "center" },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [a, b, c] = ["a", "b", "c"].map((id) => r.doc.elements.find((e) => e.id === id)!);
    expect([a, b, c].map((e) => (e as { y: number }).y)).toEqual([500, 500, 500]);
    expect((b as { x: number }).x).toBe(450);
    const t = elementBounds(r.doc.elements[1]!);
    expect(t.x + t.width / 2).toBe(500);
  });

  it("reorders and duplicates", () => {
    const r = applyOps(base(), [
      { op: "reorder", id: "bg", to: "front" },
      { op: "reorder", id: "bg", below: "title" },
      { op: "duplicate", id: "a", newId: "a2", dx: 0, dy: 120 },
    ]);
    expect(r.ok && r.doc.elements.map((e) => e.id)).toEqual(["bg", "title", "a", "a2", "b", "c"]);
  });

  it("resizes the artboard and can scale content", () => {
    const r = applyOps(base(), [{ op: "set_artboard", width: 500, height: 400, scaleContent: true }]);
    expect(r.ok && r.doc.elements[1]).toMatchObject({ x: 50, y: 50, width: 300, fontSize: 32 });
  });

  it("drops a stale measured text height when its content changes", () => {
    const doc = base();
    const withHeight = { ...doc, elements: doc.elements.map((e) => (e.id === "title" ? { ...e, height: 77 } : e)) } as DesignDoc;
    const r = applyOps(withHeight, [{ op: "update", id: "title", set: { text: "A much longer headline that wraps" } }]);
    expect(r.ok && (r.doc.elements[1] as { height?: number }).height).toBeUndefined();
  });
});
