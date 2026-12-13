import { z } from "zod";

/**
 * The scene model an AI reads and writes. It is deliberately smaller than fabric's own JSON:
 *
 * - every element has a stable, readable `id` ("title", "text_2") the model can refer to;
 * - geometry is always an axis-aligned box (x, y = top-left, before rotation) in artboard
 *   pixels, rotated about its center in degrees, so there are no origins, scales or path offsets
 *   to reason about;
 * - colors are CSS strings and gradients are angle + stops, as in CSS.
 *
 * `toFabricJSON` and `fromFabricJSON` convert to and from fabric's serialized objects.
 */

export const ColorSchema = z
  .string()
  .min(1)
  .describe("CSS color: #rgb, #rrggbb, #rrggbbaa, rgb()/rgba(), hsl()/hsla() or 'transparent'");

export const GradientStopSchema = z.object({
  offset: z.number().min(0).max(1).describe("Position along the gradient, 0..1"),
  color: ColorSchema,
});

export const LinearGradientSchema = z.object({
  type: z.literal("linear"),
  angle: z
    .number()
    .default(180)
    .describe("Degrees, CSS convention: 0 = bottom to top, 90 = left to right, 180 = top to bottom"),
  stops: z.array(GradientStopSchema).min(2),
});

export const RadialGradientSchema = z.object({
  type: z.literal("radial"),
  stops: z.array(GradientStopSchema).min(2).describe("From the center (offset 0) to the edge (offset 1)"),
});

export const PaintSchema = z.union([ColorSchema, LinearGradientSchema, RadialGradientSchema]);

export const ShadowSchema = z.object({
  color: ColorSchema.default("rgba(0,0,0,0.35)"),
  blur: z.number().min(0).default(12),
  x: z.number().default(0).describe("Horizontal offset in px"),
  y: z.number().default(4).describe("Vertical offset in px"),
});

const idField = z
  .string()
  .min(1)
  .regex(/^[A-Za-z0-9_.:-]+$/, "Use letters, digits, '_', '-', '.' or ':'")
  .describe("Stable id, unique in the design. Prefer meaningful ids such as 'headline' or 'cta-button'.");

/** fabric props this library does not model, carried through untouched on a round trip. */
const passthrough = z
  .record(z.string(), z.unknown())
  .optional()
  .describe("Internal: fabric properties carried through unchanged. Do not set.");

const base = <Id extends z.ZodType<string | undefined>>(id: Id) => ({
  id,
  name: z.string().optional().describe("Human-readable layer name"),
  rotation: z.number().default(0).describe("Degrees clockwise, about the element's center"),
  opacity: z.number().min(0).max(1).default(1),
  shadow: ShadowSchema.optional(),
  locked: z.boolean().optional().describe("Locked elements cannot be selected in the editor"),
  hidden: z.boolean().optional(),
  fabricProps: passthrough,
});

const box = {
  x: z.number().describe("Left edge in artboard px"),
  y: z.number().describe("Top edge in artboard px"),
  width: z.number().positive(),
  height: z.number().positive(),
};

const stroke = {
  stroke: ColorSchema.optional().describe("Outline color; omit for none"),
  strokeWidth: z.number().min(0).optional().describe("Outline width in px, centered on the edge"),
  strokeDash: z.array(z.number().min(0)).optional().describe("Dash pattern, e.g. [8, 4]"),
};

const makeSchemas = <Id extends z.ZodType<string | undefined>>(id: Id) => {
  const b = base(id);

  const text = z.object({
    kind: z.literal("text"),
    ...b,
    x: box.x,
    y: box.y,
    width: box.width.describe("Wrap width in px; text wraps onto new lines inside it"),
    height: z
      .number()
      .positive()
      .optional()
      .describe("Ignored on input: text height follows its content. Reported as an estimate."),
    text: z.string().describe("Use \\n for line breaks"),
    fontFamily: z.string().default("Inter"),
    fontSize: z.number().positive().default(32),
    fontWeight: z.union([z.number(), z.enum(["normal", "bold"])]).default(400),
    fontStyle: z.enum(["normal", "italic"]).default("normal"),
    color: PaintSchema.default("#111111"),
    align: z.enum(["left", "center", "right", "justify"]).default("left"),
    lineHeight: z.number().positive().default(1.2).describe("Multiple of the font size"),
    letterSpacing: z.number().default(0).describe("In thousandths of an em (fabric charSpacing), e.g. 50"),
    underline: z.boolean().optional(),
    linethrough: z.boolean().optional(),
    textBackground: ColorSchema.optional().describe("Highlight color behind the text lines"),
    ...stroke,
  });

  const shape = <K extends string>(kind: K) => ({
    kind: z.literal(kind),
    ...b,
    ...box,
    fill: PaintSchema.default("#d4d4d8"),
    ...stroke,
  });

  const rect = z.object({
    ...shape("rect"),
    cornerRadius: z.number().min(0).default(0),
  });

  const ellipse = z.object(shape("ellipse")).describe("Ellipse filling its box; equal width and height makes a circle");

  const triangle = z.object(shape("triangle")).describe("Isosceles triangle pointing up, filling its box");

  const polygon = z.object({
    ...shape("polygon"),
    points: z
      .array(z.tuple([z.number(), z.number()]))
      .min(3)
      .describe("Vertices as [x, y] relative to the element box's top-left"),
  });

  const star = z.object({
    ...shape("star"),
    spikes: z.number().int().min(3).max(64).default(5),
    innerRadius: z.number().min(0.05).max(0.95).default(0.45).describe("Inner radius as a fraction of the outer"),
  });

  const path = z.object({
    ...shape("path"),
    d: z.string().min(1).describe("SVG path data"),
    viewBox: z
      .tuple([z.number().positive(), z.number().positive()])
      .optional()
      .describe("[width, height] the path was drawn in; it is scaled to the box. Omit if d is already in box px."),
  });

  const line = z.object({
    kind: z.literal("line"),
    ...b,
    x1: z.number(),
    y1: z.number(),
    x2: z.number(),
    y2: z.number(),
    stroke: ColorSchema.default("#111111"),
    strokeWidth: z.number().positive().default(2),
    strokeDash: stroke.strokeDash,
    lineCap: z.enum(["butt", "round", "square"]).default("round"),
  });

  const image = z.object({
    kind: z.literal("image"),
    ...b,
    ...box,
    src: z.string().min(1).describe("Image URL or data: URL"),
    fit: z
      .enum(["cover", "contain", "fill"])
      .default("cover")
      .describe("cover crops to fill the box, contain letterboxes, fill stretches"),
    naturalWidth: z.number().positive().optional().describe("Intrinsic pixel width, needed for cover/contain"),
    naturalHeight: z.number().positive().optional(),
    crop: z
      .object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() })
      .optional()
      .describe("Explicit source crop in intrinsic px; overrides fit"),
    cornerRadius: z.number().min(0).optional(),
    ...stroke,
  });

  const raw = z
    .object({
      kind: z.literal("raw"),
      ...b,
      ...box,
      fabricType: z.string().describe("fabric class name, e.g. 'Group'"),
      object: z.record(z.string(), z.unknown()).describe("The serialized fabric object, kept verbatim"),
    })
    .describe("A fabric object this library does not model (e.g. a group). It can be moved, faded or removed.");

  const element = z.discriminatedUnion("kind", [text, rect, ellipse, triangle, polygon, star, path, line, image, raw]);
  return { element, text, rect, ellipse, triangle, polygon, star, path, line, image, raw };
};

const stored = makeSchemas(idField);
const fresh = makeSchemas(idField.optional());

/** An element as stored in a design: `id` required, defaults filled in. */
export const ElementSchema = stored.element;
/** An element to add: `id` may be omitted and is then generated. */
export const NewElementSchema = fresh.element;
export const ElementSchemas = stored;

export const ArtboardSchema = z.object({
  width: z.number().positive(),
  height: z.number().positive(),
  background: PaintSchema.default("#ffffff"),
});

export const DesignDocSchema = z.object({
  artboard: ArtboardSchema,
  elements: z.array(ElementSchema).describe("Back to front: later elements are drawn on top"),
  meta: z.record(z.string(), z.unknown()).optional().describe("Internal round-trip data; not for the model"),
});

export type Color = z.infer<typeof ColorSchema>;
export type GradientStop = z.infer<typeof GradientStopSchema>;
export type LinearGradient = z.infer<typeof LinearGradientSchema>;
export type RadialGradient = z.infer<typeof RadialGradientSchema>;
export type Paint = z.infer<typeof PaintSchema>;
export type Shadow = z.infer<typeof ShadowSchema>;
export type Element = z.infer<typeof ElementSchema>;
export type ElementInput = z.input<typeof NewElementSchema>;
export type ElementKind = Element["kind"];
export type ElementOf<K extends ElementKind> = Extract<Element, { kind: K }>;
export type Artboard = z.infer<typeof ArtboardSchema>;
export type DesignDoc = z.infer<typeof DesignDocSchema>;
export type DesignDocInput = z.input<typeof DesignDocSchema>;

/** Validates a design, filling in defaults. Throws a ZodError with paths on failure. */
export const parseDesign = (input: unknown): DesignDoc => DesignDocSchema.parse(input);

/** A new, empty design. */
export const createDesign = (width: number, height: number, background: Paint = "#ffffff"): DesignDoc => ({
  artboard: { width, height, background },
  elements: [],
});
