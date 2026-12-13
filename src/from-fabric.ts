import { parseColor, withAlpha } from "./color.js";
import { boundsOfPoints, rotate, round, toDeg, type Point } from "./geometry.js";
import { pathBounds, pathFromFabric, pathToString, transformPath } from "./path.js";
import { DesignDocSchema, type DesignDoc, type Element, type Paint, type Shadow } from "./schema.js";
import { boxAround, frameOf, serializedBox } from "./frame.js";
import type { ArtboardMode, Serialized } from "./to-fabric.js";

/**
 * fabric serialized JSON → design. Accepts canvas JSON (`canvas.toJSON()`, a saved project) or
 * a plain array of serialized objects. Objects the model does not cover (groups, skewed objects,
 * unknown classes) become `raw` elements that keep the original object verbatim.
 */

export type FromFabricOptions = {
  /**
   * Where the artboard is. "auto" (default) uses a first Rect named "clip" or "artboard" if
   * there is one, otherwise the canvas background with `width` x `height`.
   */
  artboard?: "auto" | "background" | { name: string };
  /** Artboard size when the background is the artboard (canvas JSON carries no size). */
  width?: number;
  height?: number;
  /** Builds an id for objects that have none. Defaults to `${kind}_${n}`. */
  makeId?: (kind: string, index: number) => string;
};

const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const str = (v: unknown) => (typeof v === "string" && v.length > 0 ? v : undefined);

/** fabric keys this library maps itself; everything else rides along in `fabricProps`. */
const MAPPED = new Set([
  "type", "version", "id", "name", "left", "top", "width", "height", "angle", "opacity", "originX", "originY",
  "scaleX", "scaleY", "fill", "stroke", "strokeWidth", "strokeDashArray", "shadow", "visible", "selectable",
  "evented", "text", "fontFamily", "fontSize", "fontWeight", "fontStyle", "textAlign", "lineHeight", "charSpacing",
  "underline", "linethrough", "textBackgroundColor", "rx", "ry", "radius", "points", "path", "x1", "y1", "x2",
  "y2", "strokeLineCap", "src", "crossOrigin", "cropX", "cropY", "clipPath", "skewX", "skewY", "startAngle",
  "endAngle", "counterClockwise",
]);

/** Values equal to fabric's defaults are dropped from `fabricProps` to keep designs small. */
const DEFAULTS: Record<string, unknown> = {
  flipX: false, flipY: false, strokeDashOffset: 0, strokeLineJoin: "miter", strokeUniform: false,
  strokeMiterLimit: 4, globalCompositeOperation: "source-over", paintFirst: "fill", fillRule: "nonzero",
  backgroundColor: "", strokeLineCap: "butt", overline: false, minWidth: 20, splitByGrapheme: false,
  direction: "ltr", pathStartOffset: 0, pathSide: "left", pathAlign: "baseline", textDecorationThickness: 66.667,
  styles: [], filters: [], resizeFilter: null, hasControls: true, lockMovementX: false, lockMovementY: false,
  lockRotation: false, lockScalingX: false, lockScalingY: false, hoverCursor: null, moveCursor: null,
  centeredRotation: true, centeredScaling: false, perPixelTargetFind: false, excludeFromExport: false,
  inverted: false, absolutePositioned: false, textAlign: "left", path: null,
};

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const extras = (o: Serialized) => {
  const out: Serialized = {};
  for (const [k, v] of Object.entries(o)) {
    if (MAPPED.has(k) || v === undefined) continue;
    if (k in DEFAULTS && sameValue(DEFAULTS[k], v)) continue;
    if (k === "styles" && v && typeof v === "object" && Object.keys(v).length === 0) continue;
    out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
};

// ---------- paints ----------

type SerializedGradient = {
  type?: string;
  coords?: Record<string, number>;
  colorStops?: { offset: number; color: string; opacity?: number }[];
  gradientUnits?: string;
};

export const paintFromFabric = (fill: unknown, w: number, h: number): Paint | undefined => {
  if (fill === null || fill === undefined || fill === "") return undefined;
  if (typeof fill === "string") return fill;
  const g = fill as SerializedGradient;
  if (!Array.isArray(g.colorStops) || g.colorStops.length === 0) return undefined;
  const stops = g.colorStops
    .map(({ offset, color, opacity }) => ({
      offset: Math.min(1, Math.max(0, num(offset))),
      color: opacity !== undefined && opacity < 1 ? withAlpha(color, opacity) : color,
    }))
    .sort((a, b) => a.offset - b.offset);
  if (stops.length === 1) stops.push({ ...stops[0]!, offset: 1 });
  if (g.type === "radial") return { type: "radial", stops };
  const c = g.coords ?? {};
  const scaleX = g.gradientUnits === "percentage" ? w : 1;
  const scaleY = g.gradientUnits === "percentage" ? h : 1;
  const dx = (num(c.x2) - num(c.x1)) * scaleX;
  const dy = (num(c.y2) - num(c.y1)) * scaleY;
  const angle = dx === 0 && dy === 0 ? 180 : (toDeg(Math.atan2(dx, -dy)) + 360) % 360;
  return { type: "linear", angle: round(angle), stops };
};

const shadowFromFabric = (s: unknown): Shadow | undefined => {
  if (!s || typeof s !== "object") return undefined;
  const o = s as Record<string, unknown>;
  return { color: str(o.color) ?? "rgba(0,0,0,0.35)", blur: num(o.blur), x: num(o.offsetX), y: num(o.offsetY) };
};

const strokeFrom = (o: Serialized) => {
  const stroke = str(o.stroke);
  if (!stroke || parseColor(stroke)?.a === 0 || num(o.strokeWidth, 1) === 0) return {};
  const dash = Array.isArray(o.strokeDashArray) && o.strokeDashArray.length ? (o.strokeDashArray as number[]) : undefined;
  return { stroke, strokeWidth: num(o.strokeWidth, 1), ...(dash ? { strokeDash: dash } : {}) };
};

// ---------- elements ----------

const isSkewed = (o: Serialized) => num(o.skewX) !== 0 || num(o.skewY) !== 0;

/** Converts one serialized fabric object. Never throws: anything unusual becomes `raw`. */
export const elementFromFabric = (o: Serialized, id: string): Element => {
  const type = String(o.type ?? "").toLowerCase();
  const f = frameOf(o);
  const w = f.width * f.sx;
  const h = f.height * f.sy;
  const base = {
    id,
    ...(str(o.name) ? { name: str(o.name) } : {}),
    rotation: round(f.angle),
    opacity: num(o.opacity, 1),
    ...(shadowFromFabric(o.shadow) ? { shadow: shadowFromFabric(o.shadow) } : {}),
    ...(o.selectable === false ? { locked: true } : {}),
    ...(o.visible === false ? { hidden: true } : {}),
    ...(extras(o) ? { fabricProps: extras(o) } : {}),
  };
  const box = boxAround(f.center, w, h);

  const raw = (): Element => ({
    kind: "raw",
    ...base,
    ...box,
    width: Math.max(box.width, 1),
    height: Math.max(box.height, 1),
    fabricType: String(o.type ?? "unknown"),
    object: o,
    fabricProps: undefined,
  });

  if (isSkewed(o)) return raw();

  switch (type) {
    case "textbox":
    case "i-text":
    case "itext":
    case "text": {
      const fontSize = num(o.fontSize, 40) * f.sy;
      return {
        kind: "text",
        ...base,
        ...box,
        width: Math.max(box.width, 1),
        height: Math.max(box.height, 1),
        text: String(o.text ?? ""),
        fontFamily: str(o.fontFamily) ?? "Times New Roman",
        fontSize: round(fontSize),
        fontWeight: (o.fontWeight as number | "normal" | "bold") ?? 400,
        fontStyle: o.fontStyle === "italic" || o.fontStyle === "oblique" ? "italic" : "normal",
        color: paintFromFabric(o.fill, w, h) ?? "#000000",
        align: (["left", "center", "right", "justify"].includes(String(o.textAlign)) ? o.textAlign : "left") as
          | "left"
          | "center"
          | "right"
          | "justify",
        lineHeight: num(o.lineHeight, 1.16),
        letterSpacing: num(o.charSpacing),
        ...(o.underline ? { underline: true } : {}),
        ...(o.linethrough ? { linethrough: true } : {}),
        ...(str(o.textBackgroundColor) ? { textBackground: str(o.textBackgroundColor) } : {}),
        ...strokeFrom(o),
      };
    }
    case "rect":
      if (w <= 0 || h <= 0) return raw();
      return {
        kind: "rect",
        ...base,
        ...box,
        fill: paintFromFabric(o.fill, w, h) ?? "transparent",
        cornerRadius: round(Math.min(num(o.rx) * f.sx, num(o.ry) * f.sy)),
        ...strokeFrom(o),
      };
    case "circle":
    case "ellipse": {
      if (type === "circle" && (num(o.startAngle) !== 0 || ![0, 360].includes(num(o.endAngle, 360)))) return raw();
      if (w <= 0 || h <= 0) return raw();
      return { kind: "ellipse", ...base, ...box, fill: paintFromFabric(o.fill, w, h) ?? "transparent", ...strokeFrom(o) };
    }
    case "triangle":
      if (w <= 0 || h <= 0) return raw();
      return { kind: "triangle", ...base, ...box, fill: paintFromFabric(o.fill, w, h) ?? "transparent", ...strokeFrom(o) };
    case "polygon":
    case "polyline": {
      const pts = Array.isArray(o.points) ? (o.points as Point[]) : [];
      if (pts.length < 3 || w <= 0 || h <= 0 || type === "polyline") return raw();
      const b = boundsOfPoints(pts);
      const offset = { x: b.x + b.width / 2, y: b.y + b.height / 2 }; // fabric's pathOffset
      return {
        kind: "polygon",
        ...base,
        ...box,
        fill: paintFromFabric(o.fill, w, h) ?? "transparent",
        points: pts.map((p) => [round((p.x - offset.x) * f.sx + w / 2), round((p.y - offset.y) * f.sy + h / 2)] as [number, number]),
        ...strokeFrom(o),
      };
    }
    case "path": {
      let cmds;
      try {
        cmds = pathFromFabric(o.path);
      } catch {
        return raw();
      }
      if (!cmds.length || w <= 0 || h <= 0) return raw();
      const b = pathBounds(cmds);
      const local = transformPath(cmds, f.sx, f.sy, -(b.x + b.width / 2) * f.sx + w / 2, -(b.y + b.height / 2) * f.sy + h / 2);
      return { kind: "path", ...base, ...box, fill: paintFromFabric(o.fill, w, h) ?? "transparent", d: pathToString(local), ...strokeFrom(o) };
    }
    case "line": {
      const p1 = rotate({ x: num(o.x1) * f.sx, y: num(o.y1) * f.sy }, f.angle);
      const p2 = rotate({ x: num(o.x2) * f.sx, y: num(o.y2) * f.sy }, f.angle);
      const { fabricProps, ...rest } = base;
      return {
        kind: "line",
        ...rest,
        ...(fabricProps ? { fabricProps } : {}),
        rotation: 0,
        x1: round(f.center.x + p1.x),
        y1: round(f.center.y + p1.y),
        x2: round(f.center.x + p2.x),
        y2: round(f.center.y + p2.y),
        stroke: str(o.stroke) ?? "#000000",
        strokeWidth: Math.max(num(o.strokeWidth, 1), 0.01),
        lineCap: (["butt", "round", "square"].includes(String(o.strokeLineCap)) ? o.strokeLineCap : "butt") as "butt" | "round" | "square",
        ...(Array.isArray(o.strokeDashArray) && o.strokeDashArray.length ? { strokeDash: o.strokeDashArray as number[] } : {}),
      };
    }
    case "image": {
      if (!str(o.src) || w <= 0 || h <= 0) return raw();
      const clip = o.clipPath as Serialized | undefined;
      if (clip && String(clip.type).toLowerCase() !== "rect") return raw();
      return {
        kind: "image",
        ...base,
        ...box,
        src: str(o.src)!,
        fit: "fill",
        crop: { x: num(o.cropX), y: num(o.cropY), width: f.width, height: f.height },
        ...(clip ? { cornerRadius: round(num(clip.rx) * f.sx) } : {}),
        ...strokeFrom(o),
      };
    }
    default:
      return raw();
  }
};

const defaultId = (kind: string, n: number) => `${kind}_${n}`;

/** Reads a fabric canvas JSON (or object array) into a validated design. */
export const fromFabricJSON = (json: unknown, options: FromFabricOptions = {}): DesignDoc => {
  const data = (typeof json === "string" ? JSON.parse(json) : json) as Serialized | Serialized[];
  const canvas: Serialized = Array.isArray(data) ? { objects: data } : data;
  const objects = (Array.isArray(canvas.objects) ? canvas.objects : []) as Serialized[];

  const wanted = options.artboard ?? "auto";
  const boardIndex =
    wanted === "background"
      ? -1
      : objects.findIndex((o, i) => {
          const name = String(o.name ?? "");
          const isRect = String(o.type).toLowerCase() === "rect";
          if (typeof wanted === "object") return isRect && name === wanted.name;
          return i === 0 && isRect && (name === "clip" || name === "artboard");
        });
  if (typeof wanted === "object" && boardIndex < 0) throw new Error(`No artboard rect named "${wanted.name}" found.`);

  const { objects: _o, background, version, ...canvasRest } = canvas;
  let artboard: ArtboardMode;
  let width: number;
  let height: number;
  let backgroundPaint: Paint | undefined;
  let offset = { x: 0, y: 0 };

  if (boardIndex >= 0) {
    const board = objects[boardIndex]!;
    const b = serializedBox(board);
    width = b.width;
    height = b.height;
    offset = { x: b.x, y: b.y };
    backgroundPaint = paintFromFabric(board.fill, width, height);
    const props = extras(board);
    artboard = { mode: "rect", name: String(board.name), left: b.x, top: b.y, ...(props ? { props: { ...props, selectable: board.selectable, hasControls: board.hasControls, evented: board.evented, shadow: board.shadow } } : {}) };
  } else {
    const fallback = boundsOfPoints(objects.flatMap((o) => {
      const b = serializedBox(o);
      return [{ x: 0, y: 0 }, { x: b.x + b.width, y: b.y + b.height }];
    }));
    width = options.width ?? num(canvas.width) ?? 0;
    height = options.height ?? num(canvas.height) ?? 0;
    if (!width) width = Math.max(1, Math.ceil(fallback.width));
    if (!height) height = Math.max(1, Math.ceil(fallback.height));
    backgroundPaint = paintFromFabric(background ?? canvas.backgroundColor, width, height);
    artboard = { mode: "background" };
  }

  const used = new Set<string>();
  const counters: Record<string, number> = {};
  const makeId = options.makeId ?? defaultId;
  const elements: Element[] = [];
  objects.forEach((o, i) => {
    if (i === boardIndex) return;
    const shifted = offset.x || offset.y ? { ...o, left: num(o.left) - offset.x, top: num(o.top) - offset.y } : o;
    let id = str(o.id);
    const draft = elementFromFabric(shifted, "tmp");
    if (!id || used.has(id)) {
      do {
        counters[draft.kind] = (counters[draft.kind] ?? 0) + 1;
        id = makeId(draft.kind, counters[draft.kind]!);
      } while (used.has(id) || objects.some((other) => other.id === id));
    }
    used.add(id);
    draft.id = id;
    elements.push(draft);
  });

  return DesignDocSchema.parse({
    artboard: { width, height, background: backgroundPaint ?? "transparent" },
    elements,
    meta: { fabric: { artboard, version: str(version), canvas: Object.keys(canvasRest).length ? canvasRest : undefined } },
  });
};

export { serializedBox };
