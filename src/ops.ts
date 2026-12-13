import { z } from "zod";

import { elementBounds, round, type Box } from "./geometry.js";
import {
  ArtboardSchema,
  ElementSchema,
  ElementSchemas,
  NewElementSchema,
  PaintSchema,
  type DesignDoc,
  type Element,
  type ElementKind,
} from "./schema.js";

/**
 * Edit operations: the verbs a model uses to change a design. Each is small, validated, and
 * reports what it did, so a model can chain them and correct itself from the messages.
 */

const ids = z.array(z.string()).min(1);

export const OperationSchema = z.discriminatedUnion("op", [
  z
    .object({
      op: z.literal("add"),
      element: NewElementSchema,
      above: z.string().optional().describe("Insert just above this element id (default: on top of everything)"),
      below: z.string().optional().describe("Insert just below this element id"),
    })
    .describe("Add an element. Omit element.id to get a generated one."),
  z
    .object({
      op: z.literal("update"),
      id: z.string(),
      set: z
        .record(z.string(), z.unknown())
        .describe("Properties to change, e.g. { \"text\": \"Hi\", \"fontSize\": 48 }. kind cannot change."),
    })
    .describe("Change properties of one element"),
  z.object({ op: z.literal("remove"), ids }).describe("Delete elements"),
  z
    .object({ op: z.literal("move"), ids, dx: z.number().default(0), dy: z.number().default(0) })
    .describe("Move elements by an offset in px"),
  z
    .object({
      op: z.literal("reorder"),
      id: z.string(),
      to: z.enum(["front", "back", "forward", "backward"]).optional(),
      above: z.string().optional().describe("Place directly above this element id"),
      below: z.string().optional().describe("Place directly below this element id"),
    })
    .describe("Change stacking order. Give exactly one of to, above or below."),
  z
    .object({
      op: z.literal("align"),
      ids,
      edge: z.enum(["left", "center", "right", "top", "middle", "bottom"]),
      relativeTo: z
        .enum(["artboard", "selection"])
        .optional()
        .describe("Default: artboard for one element, the elements' combined bounds for several"),
    })
    .describe("Align elements' visible bounds"),
  z
    .object({
      op: z.literal("distribute"),
      ids: z.array(z.string()).min(2),
      axis: z.enum(["horizontal", "vertical"]),
      gap: z.number().optional().describe("Fixed gap in px, stacking from the first element. Omit to space evenly between the outermost two."),
    })
    .describe("Space elements evenly, in the order given"),
  z
    .object({
      op: z.literal("duplicate"),
      id: z.string(),
      newId: z.string().optional(),
      dx: z.number().default(20),
      dy: z.number().default(20),
    })
    .describe("Copy an element (placed just above it)"),
  z
    .object({
      op: z.literal("set_artboard"),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      background: PaintSchema.optional(),
      scaleContent: z.boolean().default(false).describe("Scale elements with the new size (keeps the layout proportional)"),
    })
    .describe("Resize the artboard or change its background"),
]);

export type Operation = z.infer<typeof OperationSchema>;
export type OperationInput = z.input<typeof OperationSchema>;

export type OpError = { index: number; op: string; message: string };
export type ApplyResult =
  | { ok: true; doc: DesignDoc; messages: string[]; notes: string[]; changedIds: string[] }
  | { ok: false; doc: DesignDoc; errors: OpError[]; messages: string[] };

/** Property names models often borrow from CSS or fabric, mapped to this schema's names. */
const ALIASES: Partial<Record<ElementKind | "*", Record<string, string>>> = {
  "*": { angle: "rotation", left: "x", top: "y", strokeDashArray: "strokeDash", visible: "hidden" },
  text: {
    fill: "color",
    textAlign: "align",
    charSpacing: "letterSpacing",
    textBackgroundColor: "textBackground",
    backgroundColor: "textBackground",
    content: "text",
    font: "fontFamily",
  },
  rect: { rx: "cornerRadius", ry: "cornerRadius", borderRadius: "cornerRadius", color: "fill", backgroundColor: "fill" },
  ellipse: { color: "fill" },
  triangle: { color: "fill" },
  polygon: { color: "fill" },
  star: { color: "fill", points: "spikes" },
  path: { color: "fill", path: "d" },
  image: { url: "src", objectFit: "fit", borderRadius: "cornerRadius" },
  line: { color: "stroke", width: "strokeWidth" },
};

const keysOf = (kind: ElementKind) => new Set(Object.keys(ElementSchemas[kind].shape));

/** Renames aliased keys and reports unknown ones. */
const normalizeKeys = (kind: ElementKind, set: Record<string, unknown>, notes: string[]) => {
  const allowed = keysOf(kind);
  const out: Record<string, unknown> = {};
  const unknown: string[] = [];
  for (const [key, value] of Object.entries(set)) {
    if (allowed.has(key)) {
      out[key] = value;
      continue;
    }
    const alias = ALIASES[kind]?.[key] ?? ALIASES["*"]?.[key];
    if (alias && allowed.has(alias)) {
      out[alias] = alias === "hidden" && key === "visible" ? !value : value;
      notes.push(`"${key}" was read as "${alias}" for ${kind} elements.`);
    } else {
      unknown.push(key);
    }
  }
  if (unknown.length) {
    throw new Error(
      `Unknown propert${unknown.length > 1 ? "ies" : "y"} ${unknown.map((k) => `"${k}"`).join(", ")} for ${kind}. ` +
        `Allowed: ${[...allowed].filter((k) => k !== "fabricProps" && k !== "kind").join(", ")}.`,
    );
  }
  return out;
};

export const formatZodError = (error: z.ZodError) =>
  error.issues
    .map((issue) => `${issue.path.length ? issue.path.join(".") : "(root)"}: ${issue.message}`)
    .join("; ");

const parseElement = (input: unknown) => {
  const parsed = ElementSchema.safeParse(input);
  if (!parsed.success) throw new Error(formatZodError(parsed.error));
  return parsed.data;
};

/** Text height follows content; drop a stale measured height when layout inputs change. */
const TEXT_LAYOUT_KEYS = ["text", "fontSize", "fontFamily", "fontWeight", "width", "lineHeight", "letterSpacing"];

export const nextId = (doc: DesignDoc, kind: string) => {
  const taken = new Set(doc.elements.map((e) => e.id));
  let n = doc.elements.filter((e) => e.kind === kind).length + 1;
  while (taken.has(`${kind}_${n}`)) n++;
  return `${kind}_${n}`;
};

const indexOf = (doc: DesignDoc, id: string) => {
  const i = doc.elements.findIndex((e) => e.id === id);
  if (i < 0) {
    const known = doc.elements.map((e) => e.id);
    throw new Error(`No element "${id}". Existing ids: ${known.length ? known.join(", ") : "(none)"}.`);
  }
  return i;
};

export const translateElement = (el: Element, dx: number, dy: number): Element => {
  if (!dx && !dy) return el;
  if (el.kind === "line") return { ...el, x1: round(el.x1 + dx), y1: round(el.y1 + dy), x2: round(el.x2 + dx), y2: round(el.y2 + dy) };
  return { ...el, x: round(el.x + dx), y: round(el.y + dy) };
};

const scaleElement = (el: Element, sx: number, sy: number): Element => {
  const s = Math.min(sx, sy);
  if (el.kind === "line") return { ...el, x1: el.x1 * sx, y1: el.y1 * sy, x2: el.x2 * sx, y2: el.y2 * sy, strokeWidth: el.strokeWidth * s };
  if (el.kind === "raw") return { ...el, x: el.x * sx, y: el.y * sy };
  const scaled = { ...el, x: round(el.x * sx), y: round(el.y * sy), width: round(el.width * sx) };
  if (el.kind === "text") {
    const { height: _h, ...text } = { ...scaled, fontSize: round(el.fontSize * s) } as typeof el;
    return text;
  }
  const withHeight = { ...scaled, height: round((el as { height: number }).height * sy) } as Element;
  if (withHeight.kind === "polygon") withHeight.points = withHeight.points.map(([x, y]) => [round(x * sx), round(y * sy)]);
  return withHeight;
};

const unionBounds = (boxes: Box[]): Box => {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.width));
  const btm = Math.max(...boxes.map((b) => b.y + b.height));
  return { x, y, width: r - x, height: btm - y };
};

const describeBox = (b: Box) => `(${round(b.x)}, ${round(b.y)}) ${round(b.width)}x${round(b.height)}`;

/** Applies one operation. Throws with a model-readable message on invalid input. */
export const applyOp = (doc: DesignDoc, input: OperationInput, notes: string[] = []): { doc: DesignDoc; message: string; changed: string[] } => {
  let pre = input as Record<string, unknown>;
  const draft = pre?.element as Record<string, unknown> | undefined;
  if (pre?.op === "add" && draft && typeof draft === "object" && typeof draft.kind === "string" && draft.kind in ElementSchemas && draft.kind !== "element") {
    // Normalize before parsing: the schema would otherwise drop unknown keys silently.
    pre = { ...pre, element: { ...normalizeKeys(draft.kind as ElementKind, draft, notes), kind: draft.kind } };
  }
  const parsedOp = OperationSchema.safeParse(pre);
  if (!parsedOp.success) throw new Error(formatZodError(parsedOp.error));
  const op = parsedOp.data;
  const elements = [...doc.elements];

  switch (op.op) {
    case "add": {
      const kind = op.element.kind;
      const raw: Record<string, unknown> = { ...op.element };
      const id = (raw.id as string | undefined) ?? nextId(doc, kind);
      if (elements.some((e) => e.id === id)) throw new Error(`Id "${id}" is already used. Pick another id or update the existing element.`);
      if (kind === "text") delete raw.height;
      const el = parseElement({ ...raw, id });
      let at = elements.length;
      if (op.above) at = indexOf(doc, op.above) + 1;
      else if (op.below) at = indexOf(doc, op.below);
      elements.splice(at, 0, el);
      return { doc: { ...doc, elements }, message: `Added ${kind} "${id}" at ${describeBox(elementBounds(el))}.`, changed: [id] };
    }
    case "update": {
      const i = indexOf(doc, op.id);
      const current = elements[i]!;
      if ("kind" in op.set && op.set.kind !== current.kind) {
        throw new Error(`Cannot change kind of "${op.id}" from ${current.kind} to ${String(op.set.kind)}; remove it and add a new element.`);
      }
      if ("id" in op.set && op.set.id !== current.id) throw new Error(`Ids are permanent; add a new element instead of renaming "${op.id}".`);
      const set = normalizeKeys(current.kind, op.set, notes);
      if (current.kind === "raw") {
        const allowed = new Set(["x", "y", "opacity", "hidden", "locked", "name"]);
        const bad = Object.keys(set).filter((k) => !allowed.has(k));
        if (bad.length) throw new Error(`"${op.id}" is a raw ${current.fabricType}; only ${[...allowed].join(", ")} can change.`);
      }
      const next: Record<string, unknown> = { ...current, ...set };
      for (const [k, v] of Object.entries(set)) if (v === null) delete next[k];
      if (current.kind === "text" && !("height" in set) && TEXT_LAYOUT_KEYS.some((k) => k in set)) delete next.height;
      const el = parseElement(next);
      elements[i] = el;
      return { doc: { ...doc, elements }, message: `Updated "${op.id}" (${Object.keys(set).join(", ")}).`, changed: [op.id] };
    }
    case "remove": {
      for (const id of op.ids) indexOf(doc, id);
      const gone = new Set(op.ids);
      return { doc: { ...doc, elements: elements.filter((e) => !gone.has(e.id)) }, message: `Removed ${op.ids.map((id) => `"${id}"`).join(", ")}.`, changed: [] };
    }
    case "move": {
      for (const id of op.ids) {
        const i = indexOf(doc, id);
        elements[i] = translateElement(elements[i]!, op.dx, op.dy);
      }
      return { doc: { ...doc, elements }, message: `Moved ${op.ids.length} element(s) by (${op.dx}, ${op.dy}).`, changed: op.ids };
    }
    case "reorder": {
      const given = [op.to, op.above, op.below].filter((v) => v !== undefined).length;
      if (given !== 1) throw new Error("reorder needs exactly one of: to, above, below.");
      const from = indexOf(doc, op.id);
      const [el] = elements.splice(from, 1);
      let at: number;
      if (op.above || op.below) {
        const target = elements.findIndex((e) => e.id === (op.above ?? op.below));
        if (target < 0) throw new Error(`No element "${op.above ?? op.below}".`);
        at = op.above ? target + 1 : target;
      } else {
        at = { front: elements.length, back: 0, forward: Math.min(from + 1, elements.length), backward: Math.max(from - 1, 0) }[op.to!];
      }
      elements.splice(at, 0, el!);
      return { doc: { ...doc, elements }, message: `"${op.id}" is now at layer ${at + 1} of ${elements.length} (1 = back).`, changed: [op.id] };
    }
    case "align": {
      const idx = op.ids.map((id) => indexOf(doc, id));
      const relativeTo = op.relativeTo ?? (op.ids.length === 1 ? "artboard" : "selection");
      const target: Box =
        relativeTo === "artboard"
          ? { x: 0, y: 0, width: doc.artboard.width, height: doc.artboard.height }
          : unionBounds(idx.map((i) => elementBounds(elements[i]!)));
      for (const i of idx) {
        const b = elementBounds(elements[i]!);
        const dx = { left: target.x - b.x, center: target.x + target.width / 2 - (b.x + b.width / 2), right: target.x + target.width - (b.x + b.width) }[op.edge as "left"] ?? 0;
        const dy = { top: target.y - b.y, middle: target.y + target.height / 2 - (b.y + b.height / 2), bottom: target.y + target.height - (b.y + b.height) }[op.edge as "top"] ?? 0;
        elements[i] = translateElement(elements[i]!, dx, dy);
      }
      return { doc: { ...doc, elements }, message: `Aligned ${op.ids.length} element(s) ${op.edge} to the ${relativeTo}.`, changed: op.ids };
    }
    case "distribute": {
      const idx = op.ids.map((id) => indexOf(doc, id));
      const horizontal = op.axis === "horizontal";
      const boxes = idx.map((i) => elementBounds(elements[i]!));
      const pos = (b: Box) => (horizontal ? b.x : b.y);
      const size = (b: Box) => (horizontal ? b.width : b.height);
      let gap = op.gap;
      if (gap === undefined) {
        const first = boxes[0]!;
        const last = boxes[boxes.length - 1]!;
        const span = pos(last) + size(last) - pos(first);
        gap = (span - boxes.reduce((s, b) => s + size(b), 0)) / (boxes.length - 1);
      }
      let cursor = pos(boxes[0]!);
      idx.forEach((i, k) => {
        const b = boxes[k]!;
        const delta = cursor - pos(b);
        elements[i] = translateElement(elements[i]!, horizontal ? delta : 0, horizontal ? 0 : delta);
        cursor += size(b) + gap!;
      });
      return { doc: { ...doc, elements }, message: `Distributed ${op.ids.length} elements ${op.axis}ly with a ${round(gap)}px gap.`, changed: op.ids };
    }
    case "duplicate": {
      const i = indexOf(doc, op.id);
      const source = elements[i]!;
      const id = op.newId ?? nextId(doc, source.kind);
      if (elements.some((e) => e.id === id)) throw new Error(`Id "${id}" is already used.`);
      const copy = translateElement({ ...structuredClone(source), id }, op.dx, op.dy);
      elements.splice(i + 1, 0, copy);
      return { doc: { ...doc, elements }, message: `Duplicated "${op.id}" as "${id}".`, changed: [id] };
    }
    case "set_artboard": {
      const artboard = ArtboardSchema.parse({
        width: op.width ?? doc.artboard.width,
        height: op.height ?? doc.artboard.height,
        background: op.background ?? doc.artboard.background,
      });
      const sx = artboard.width / doc.artboard.width;
      const sy = artboard.height / doc.artboard.height;
      const next = op.scaleContent && (sx !== 1 || sy !== 1) ? elements.map((e) => scaleElement(e, sx, sy)) : elements;
      return {
        doc: { ...doc, artboard, elements: next },
        message: `Artboard is ${artboard.width}x${artboard.height}${op.scaleContent ? ", content scaled" : ""}.`,
        changed: op.scaleContent ? next.map((e) => e.id) : [],
      };
    }
  }
};

/**
 * Applies operations in order, atomically: if any fails, nothing changes and the error names
 * the failing operation's index. The input design is never mutated.
 */
export const applyOps = (doc: DesignDoc, ops: OperationInput[]): ApplyResult => {
  let current = doc;
  const messages: string[] = [];
  const notes: string[] = [];
  const changed = new Set<string>();
  for (let index = 0; index < ops.length; index++) {
    const op = ops[index]!;
    try {
      const result = applyOp(current, op, notes);
      current = result.doc;
      messages.push(result.message);
      result.changed.forEach((id) => changed.add(id));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { ok: false, doc, messages, errors: [{ index, op: String((op as { op?: unknown }).op ?? "?"), message }] };
    }
  }
  const alive = new Set(current.elements.map((e) => e.id));
  return { ok: true, doc: current, messages, notes: [...new Set(notes)], changedIds: [...changed].filter((id) => alive.has(id)) };
};
