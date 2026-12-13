import { z } from "zod";

import { describeDesign, describeElement, designForModel } from "./describe.js";
import { formatIssues, lintDesign, type LintOptions } from "./lint.js";
import { applyOps, formatZodError, nextId, OperationSchema, type OperationInput } from "./ops.js";
import { ArtboardSchema, DesignDocSchema, NewElementSchema, type DesignDoc } from "./schema.js";

/**
 * LLM tools over a design, in a provider-neutral shape with adapters for the Anthropic and
 * OpenAI APIs and MCP. The tools keep the design in memory; persist it from `onChange`.
 */

export type JSONSchema = Record<string, unknown>;
export type ToolSpec = { name: string; description: string; inputSchema: JSONSchema };
export type ToolImage = { mimeType: string; data: string };
export type ToolOutput = { text: string; isError?: boolean; image?: ToolImage };

export type DesignToolsOptions = {
  doc: DesignDoc;
  /** Called after every successful change, with the new design. */
  onChange?: (doc: DesignDoc, change: { tool: string; changedIds: string[] }) => void | Promise<void>;
  /** Draws the design (e.g. via fabric/node or the browser canvas). Enables the render tool. */
  render?: (doc: DesignDoc) => Promise<ToolImage>;
  /** Tool name prefix. Default "design_". */
  prefix?: string;
  lint?: LintOptions;
};

/** Hidden internals the model should never see or write. */
const HIDDEN_KEYS = new Set(["fabricProps", "meta"]);

const cleanSchema = (node: unknown, dropRaw: boolean): unknown => {
  if (Array.isArray(node)) {
    return node
      .filter((item) => !(dropRaw && (item as { properties?: { kind?: { const?: string } } })?.properties?.kind?.const === "raw"))
      .map((item) => cleanSchema(item, dropRaw));
  }
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === "$schema") continue;
    if (k === "properties" && v && typeof v === "object") {
      out[k] = Object.fromEntries(
        Object.entries(v).filter(([name]) => !HIDDEN_KEYS.has(name)).map(([name, s]) => [name, cleanSchema(s, dropRaw)]),
      );
    } else if (k === "required" && Array.isArray(v)) {
      out[k] = v.filter((name) => !HIDDEN_KEYS.has(name));
    } else {
      out[k] = cleanSchema(v, dropRaw);
    }
  }
  return out;
};

/** JSON Schema for tool inputs: input-side (defaults optional), internals removed. */
export const toolJSONSchema = (schema: z.ZodType, { dropRaw = true } = {}): JSONSchema =>
  cleanSchema(z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }), dropRaw) as JSONSchema;

const ReadInput = z.object({
  format: z.enum(["outline", "json"]).default("outline").describe("outline: one line per element (compact). json: full properties."),
  ids: z.array(z.string()).optional().describe("Only these elements"),
});

const EditInput = z.object({
  operations: z.array(OperationSchema).min(1).describe("Applied in order, all or nothing"),
});

const WriteInput = z.object({
  artboard: ArtboardSchema,
  elements: z.array(NewElementSchema).describe("Back to front. Give each element a meaningful id."),
});

const CheckInput = z.object({ ids: z.array(z.string()).optional().describe("Only issues touching these elements") });

export const DESIGN_AGENT_PROMPT = `You edit a visual design (a fabric.js canvas) through tools.

Model:
- The artboard is W x H px; (0, 0) is its top-left. x, y are an element's top-left before rotation; rotation is degrees clockwise about the element's center.
- Elements are listed back to front: later elements draw on top. Every element has a unique id; refer to elements by id.
- Kinds: text, rect, ellipse (circle = equal width/height), triangle, star, polygon, path (SVG d), line (x1,y1 → x2,y2), image, raw (unmodelled fabric object: move/fade/hide/remove only).
- Text wraps inside its width; its height follows its content (reported as an estimate, "~").
- Colors are CSS strings. Gradients: {"type":"linear","angle":180,"stops":[{"offset":0,"color":"#..."},{"offset":1,"color":"#..."}]}.

Workflow:
1. Read the design first unless you just created it.
2. Make changes in as few edit calls as possible: batch operations; they apply all-or-nothing.
3. Read the issues returned after each edit and fix real problems (clipped text, low contrast, overlaps).
4. When a render tool is available, render once at the end and fix anything that looks wrong.

Layout habits: keep ~5% margins, align related items to shared edges, use 2-3 font sizes with clear hierarchy, keep text contrast at least 4.5:1.`;

export const createDesignTools = (options: DesignToolsOptions) => {
  const prefix = options.prefix ?? "design_";
  let doc = DesignDocSchema.parse(options.doc);

  const name = {
    read: `${prefix}read`,
    write: `${prefix}write`,
    edit: `${prefix}edit`,
    check: `${prefix}check`,
    render: `${prefix}render`,
  };

  const tools: ToolSpec[] = [
    {
      name: name.read,
      description: "Read the current design: artboard and every element with its id, position, size and style.",
      inputSchema: toolJSONSchema(ReadInput),
    },
    {
      name: name.edit,
      description:
        "Change the design with a batch of operations: add, update, remove, move, reorder, align, distribute, duplicate, set_artboard. " +
        "All-or-nothing: if one fails, none apply and the error says which. Returns what changed and any layout issues it caused.",
      inputSchema: toolJSONSchema(EditInput),
    },
    {
      name: name.write,
      description: "Replace the whole design with a new artboard and elements. Use to create a design from scratch; use the edit tool for changes.",
      inputSchema: toolJSONSchema(WriteInput),
    },
    {
      name: name.check,
      description: "Check the design for problems: elements off the artboard, clipped or overlapping text, small text, low contrast.",
      inputSchema: toolJSONSchema(CheckInput),
    },
    ...(options.render
      ? [{ name: name.render, description: "Render the design to an image to check how it looks.", inputSchema: toolJSONSchema(z.object({})) }]
      : []),
  ];

  const commit = async (next: DesignDoc, tool: string, changedIds: string[]) => {
    doc = next;
    await options.onChange?.(doc, { tool, changedIds });
  };

  const issuesFor = (ids?: string[]) => formatIssues(lintDesign(doc, { ...options.lint, ...(ids ? { ids } : {}) }));

  const execute = async (tool: string, input: unknown): Promise<ToolOutput> => {
    try {
      switch (tool) {
        case name.read: {
          const args = ReadInput.parse(input ?? {});
          const ids = args.ids ? { ids: args.ids } : {};
          return { text: args.format === "json" ? JSON.stringify(designForModel(doc, ids)) : describeDesign(doc, ids) };
        }
        case name.edit: {
          const raw = (input ?? {}) as { operations?: unknown };
          if (!Array.isArray(raw.operations) || raw.operations.length === 0) {
            return { text: "operations must be a non-empty array.", isError: true };
          }
          const result = applyOps(doc, raw.operations as OperationInput[]);
          if (!result.ok) {
            const e = result.errors[0]!;
            return {
              isError: true,
              text: `Nothing was applied. Operation #${e.index} (${e.op}) failed: ${e.message}\nFix it and send the whole batch again.`,
            };
          }
          await commit(result.doc, tool, result.changedIds);
          const changed = result.changedIds.map((id) => doc.elements.find((el) => el.id === id)).filter((el) => el !== undefined);
          return {
            text: [
              ...result.messages,
              ...(result.notes.length ? ["Notes:", ...result.notes.map((n) => `- ${n}`)] : []),
              ...(changed.length ? ["Now:", ...changed.map((el) => `- ${describeElement(el)}`)] : []),
              "Issues:",
              issuesFor(result.changedIds.length ? result.changedIds : undefined),
            ].join("\n"),
          };
        }
        case name.write: {
          const parsed = WriteInput.safeParse(input);
          if (!parsed.success) return { isError: true, text: `Invalid design: ${formatZodError(parsed.error)}` };
          let next: DesignDoc = { artboard: parsed.data.artboard, elements: [], ...(doc.meta ? { meta: doc.meta } : {}) };
          const ops = parsed.data.elements.map((element) => ({ op: "add" as const, element }));
          const result = applyOps(next, ops);
          if (!result.ok) {
            const e = result.errors[0]!;
            return { isError: true, text: `Nothing was written. Element #${e.index} is invalid: ${e.message}` };
          }
          next = result.doc;
          await commit(next, tool, next.elements.map((el) => el.id));
          return { text: [`Design written: ${next.elements.length} elements.`, describeDesign(next), "Issues:", issuesFor()].join("\n") };
        }
        case name.check: {
          const args = CheckInput.parse(input ?? {});
          return { text: issuesFor(args.ids) };
        }
        case name.render: {
          if (!options.render) break;
          const image = await options.render(doc);
          return { text: `Rendered ${doc.artboard.width}x${doc.artboard.height}.`, image };
        }
      }
      return { isError: true, text: `Unknown tool "${tool}". Available: ${tools.map((t) => t.name).join(", ")}.` };
    } catch (error) {
      const message = error instanceof z.ZodError ? formatZodError(error) : error instanceof Error ? error.message : String(error);
      return { isError: true, text: message };
    }
  };

  return {
    tools,
    names: name,
    execute,
    systemPrompt: DESIGN_AGENT_PROMPT,
    /** The current design. */
    get doc() {
      return doc;
    },
    /** Replace the design (e.g. after the user edited the canvas). */
    setDoc(next: DesignDoc) {
      doc = DesignDocSchema.parse(next);
    },
    nextId: (kind: string) => nextId(doc, kind),

    /** For the Anthropic Messages API `tools` parameter. */
    anthropic: () =>
      tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema as { type: "object"; [key: string]: unknown } })),
    /** Turns a tool output into Anthropic `tool_result` content. */
    anthropicResult: (toolUseId: string, out: ToolOutput) => ({
      type: "tool_result" as const,
      tool_use_id: toolUseId,
      is_error: out.isError ?? false,
      content: [
        { type: "text" as const, text: out.text },
        ...(out.image ? [{ type: "image" as const, source: { type: "base64" as const, media_type: out.image.mimeType as "image/png" | "image/jpeg" | "image/gif" | "image/webp", data: out.image.data } }] : []),
      ],
    }),
    /** For OpenAI Chat Completions `tools`. */
    openai: () => tools.map((t) => ({ type: "function" as const, function: { name: t.name, description: t.description, parameters: t.inputSchema } })),
    /** For the OpenAI Responses API `tools`. */
    openaiResponses: () => tools.map((t) => ({ type: "function" as const, name: t.name, description: t.description, parameters: t.inputSchema, strict: false })),
    /** For an MCP server's tools/list; pair with `mcpResult` in tools/call. */
    mcp: () => tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })),
    mcpResult: (out: ToolOutput) => ({
      isError: out.isError ?? false,
      content: [
        { type: "text" as const, text: out.text },
        ...(out.image ? [{ type: "image" as const, mimeType: out.image.mimeType, data: out.image.data }] : []),
      ],
    }),
  };
};

export type DesignTools = ReturnType<typeof createDesignTools>;
