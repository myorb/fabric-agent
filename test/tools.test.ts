import { describe, expect, it } from "vitest";

import { createDesign, createDesignTools } from "../src/index.js";

describe("createDesignTools", () => {
  const make = () => createDesignTools({ doc: createDesign(1080, 1080, "#0f172a") });

  it("exposes JSON schemas without internals", () => {
    const tools = make();
    expect(tools.tools.map((t) => t.name)).toEqual(["design_read", "design_edit", "design_write", "design_check"]);
    const schemas = JSON.stringify(tools.tools.map((t) => t.inputSchema));
    expect(schemas).not.toContain("fabricProps");
    expect(schemas).not.toContain('"raw"');
    expect(schemas).not.toContain("$schema");
    for (const t of tools.anthropic()) expect(t.input_schema).toMatchObject({ type: "object" });
    expect(tools.openai()[0]).toMatchObject({ type: "function", function: { name: "design_read" } });
  });

  it("writes, edits, and reports issues in model-readable text", async () => {
    const tools = make();
    const changes: string[][] = [];
    const t = createDesignTools({ doc: tools.doc, onChange: (_d, c) => void changes.push(c.changedIds) });

    const written = await t.execute("design_write", {
      artboard: { width: 1080, height: 1080, background: "#0f172a" },
      elements: [
        { id: "title", kind: "text", x: 80, y: 120, width: 920, text: "Summer Sale", fontSize: 96, color: "#ffffff" },
        { kind: "rect", x: 80, y: 880, width: 360, height: 96, fill: "#f97316" },
      ],
    });
    expect(written.isError).toBeFalsy();
    expect(written.text).toContain("[rect_1] rect at (80, 880)");

    const edit = await t.execute("design_edit", { operations: [{ op: "update", id: "title", set: { color: "#1e293b" } }] });
    expect(edit.text).toContain('Updated "title" (color)');
    expect(edit.text).toContain("low-contrast");
    expect(changes).toEqual([["title", "rect_1"], ["title"]]);

    const failed = await t.execute("design_edit", { operations: [{ op: "remove", ids: ["ghost"] }] });
    expect(failed).toMatchObject({ isError: true });
    expect(failed.text).toMatch(/^Nothing was applied\. Operation #0 \(remove\) failed: No element "ghost"/);

    const json = await t.execute("design_read", { format: "json" });
    expect(JSON.parse(json.text).elements).toHaveLength(2);
  });

  it("adds a render tool and returns images in provider shapes", async () => {
    const t = createDesignTools({ doc: createDesign(10, 10), render: async () => ({ mimeType: "image/png", data: "AAA" }) });
    const out = await t.execute("design_render", {});
    expect(t.anthropicResult("tu_1", out).content[1]).toEqual({ type: "image", source: { type: "base64", media_type: "image/png", data: "AAA" } });
    expect(t.mcpResult(out).content[1]).toEqual({ type: "image", mimeType: "image/png", data: "AAA" });
  });
});
