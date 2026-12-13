import { center, elementBox, rotate, round, toRad, type Box, type Point } from "./geometry.js";
import { serializedBox } from "./frame.js";
import { parsePath, pathBounds, pathToString, transformPath } from "./path.js";
import type { DesignDoc, Element, ElementOf, Paint, Shadow } from "./schema.js";

/**
 * Design → fabric serialized JSON. Pure: no fabric import, so it runs on servers, in workers and
 * in the browser alike. Load the result with `canvas.loadFromJSON()` or enliven single objects
 * with `util.enlivenObjects()`.
 *
 * Every object is written with explicit `originX: "left"`, `originY: "top"` and scale 1, so it
 * lands in the same place whatever origin defaults the host app configured (fabric 6+ defaults
 * to center).
 */

export type Serialized = Record<string, unknown>;

export type ArtboardMode =
  /** Background on the canvas itself; element (0,0) is canvas (0,0). */
  | { mode: "background" }
  /** A locked rect drawn first carries the background, as many editors do (named e.g. "clip"). */
  | { mode: "rect"; name?: string; left?: number; top?: number; props?: Serialized };

export type ToFabricOptions = {
  /** How the artboard is represented. Defaults to what `fromFabricJSON` found, else background. */
  artboard?: ArtboardMode;
  /** `version` written into the JSON. */
  version?: string;
};

export type FabricJSON = { version: string; objects: Serialized[]; background?: unknown; [key: string]: unknown };

const DEFAULT_VERSION = "7.4.0";

// ---------- paints ----------

/** Converts a paint to a fabric fill (string or serialized Gradient) for a box of w x h. */
export const paintToFabric = (paint: Paint | undefined, w: number, h: number): unknown => {
  if (paint === undefined) return null;
  if (typeof paint === "string") return paint;
  const colorStops = [...paint.stops].sort((a, b) => a.offset - b.offset).map(({ offset, color }) => ({ offset, color }));
  if (paint.type === "radial") {
    return {
      type: "radial",
      gradientUnits: "percentage",
      coords: { x1: 0.5, y1: 0.5, r1: 0, x2: 0.5, y2: 0.5, r2: 0.5 },
      colorStops,
      offsetX: 0,
      offsetY: 0,
    };
  }
  // CSS: the gradient line passes through the center at `angle`, long enough that the corners
  // get the first and last colors.
  const a = toRad(paint.angle);
  const dx = Math.sin(a);
  const dy = -Math.cos(a);
  const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  const fx = (v: number) => round((w / 2 + v) / (w || 1) * 1000) / 1000;
  const fy = (v: number) => round((h / 2 + v) / (h || 1) * 1000) / 1000;
  return {
    type: "linear",
    gradientUnits: "percentage",
    coords: { x1: fx(-dx * half), y1: fy(-dy * half), x2: fx(dx * half), y2: fy(dy * half) },
    colorStops,
    offsetX: 0,
    offsetY: 0,
  };
};

const shadowToFabric = (s: Shadow | undefined) =>
  s ? { color: s.color, blur: s.blur, offsetX: s.x, offsetY: s.y, affectStroke: false, nonScaling: false } : null;

// ---------- placement ----------

/**
 * left/top (origin top-left) for a fabric object whose own geometry is `inner` (in element-box
 * coordinates), rotated by `angle` about the element box's center, with fabric's stroke-inclusive
 * dimensions.
 */
const place = (box: Box, inner: Box, angle: number, strokeWidth: number) => {
  const c = center(box);
  const offset = rotate({ x: inner.x + inner.width / 2 - box.width / 2, y: inner.y + inner.height / 2 - box.height / 2 }, angle);
  const objCenter: Point = { x: c.x + offset.x, y: c.y + offset.y };
  const corner = rotate({ x: -(inner.width + strokeWidth) / 2, y: -(inner.height + strokeWidth) / 2 }, angle);
  return { left: round(objCenter.x + corner.x), top: round(objCenter.y + corner.y), angle: round(angle) };
};

const strokeProps = (el: { stroke?: string | undefined; strokeWidth?: number | undefined; strokeDash?: number[] | undefined }) => {
  const width = el.stroke ? (el.strokeWidth ?? 1) : 0;
  return {
    stroke: el.stroke ?? null,
    strokeWidth: width,
    strokeDashArray: el.strokeDash?.length ? el.strokeDash : null,
  };
};

const common = (el: Element) => ({
  id: el.id,
  ...(el.name !== undefined ? { name: el.name } : {}),
  originX: "left",
  originY: "top",
  scaleX: 1,
  scaleY: 1,
  opacity: el.opacity,
  shadow: shadowToFabric(el.shadow),
  visible: !el.hidden,
  ...(el.locked ? { selectable: false, evented: false } : {}),
});

const starPoints = (el: ElementOf<"star">): Point[] =>
  Array.from({ length: el.spikes * 2 }, (_, i) => {
    const r = i % 2 === 0 ? 1 : el.innerRadius;
    const a = (Math.PI / el.spikes) * i - Math.PI / 2;
    return { x: (el.width / 2) * (1 + r * Math.cos(a)), y: (el.height / 2) * (1 + r * Math.sin(a)) };
  });

const polygonObject = (el: Element & { x: number; y: number; width: number; height: number }, points: Point[], fill: Paint, stroke: ReturnType<typeof strokeProps>) => {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const inner = { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
  return {
    type: "Polygon",
    ...place(elementBox(el), inner, el.rotation, stroke.strokeWidth),
    width: round(inner.width),
    height: round(inner.height),
    points: points.map((p) => ({ x: round(p.x), y: round(p.y) })),
    fill: paintToFabric(fill, inner.width, inner.height),
    ...stroke,
  };
};

/** Image props for a given intrinsic size; also used by the live canvas binding once loaded. */
export const imageGeometry = (el: ElementOf<"image">, natural?: { width: number; height: number }) => {
  const nw = natural?.width ?? el.naturalWidth;
  const nh = natural?.height ?? el.naturalHeight;
  if (el.crop) {
    const { x, y, width, height } = el.crop;
    return { cropX: x, cropY: y, width, height, scaleX: el.width / width, scaleY: el.height / height, inner: { x: 0, y: 0, width: el.width, height: el.height } };
  }
  if (!nw || !nh) {
    // Size unknown: draw at 1:1 into the box until the image loads (see bindCanvas).
    return { cropX: 0, cropY: 0, width: el.width, height: el.height, scaleX: 1, scaleY: 1, inner: { x: 0, y: 0, width: el.width, height: el.height } };
  }
  if (el.fit === "fill") {
    return { cropX: 0, cropY: 0, width: nw, height: nh, scaleX: el.width / nw, scaleY: el.height / nh, inner: { x: 0, y: 0, width: el.width, height: el.height } };
  }
  if (el.fit === "contain") {
    const s = Math.min(el.width / nw, el.height / nh);
    const w = nw * s;
    const h = nh * s;
    return { cropX: 0, cropY: 0, width: nw, height: nh, scaleX: s, scaleY: s, inner: { x: (el.width - w) / 2, y: (el.height - h) / 2, width: w, height: h } };
  }
  const s = Math.max(el.width / nw, el.height / nh);
  const cw = el.width / s;
  const ch = el.height / s;
  return { cropX: (nw - cw) / 2, cropY: (nh - ch) / 2, width: cw, height: ch, scaleX: s, scaleY: s, inner: { x: 0, y: 0, width: el.width, height: el.height } };
};

/** One element as a serialized fabric object. */
export const elementToFabric = (el: Element): Serialized => {
  const base = { ...(el.fabricProps ?? {}), ...common(el) };
  switch (el.kind) {
    case "text": {
      const box = elementBox(el);
      const stroke = strokeProps(el);
      return {
        ...base,
        type: "Textbox",
        ...place(box, { x: 0, y: 0, width: box.width, height: box.height }, el.rotation, stroke.strokeWidth),
        width: round(el.width),
        text: el.text,
        fontFamily: el.fontFamily,
        fontSize: el.fontSize,
        fontWeight: el.fontWeight,
        fontStyle: el.fontStyle,
        fill: paintToFabric(el.color, box.width, box.height),
        textAlign: el.align,
        lineHeight: el.lineHeight,
        charSpacing: el.letterSpacing,
        underline: el.underline ?? false,
        linethrough: el.linethrough ?? false,
        textBackgroundColor: el.textBackground ?? "",
        ...stroke,
      };
    }
    case "rect":
    case "ellipse":
    case "triangle": {
      const box = elementBox(el);
      const stroke = strokeProps(el);
      const geometry = place(box, { x: 0, y: 0, width: box.width, height: box.height }, el.rotation, stroke.strokeWidth);
      const fill = paintToFabric(el.fill, box.width, box.height);
      const size = { width: round(el.width), height: round(el.height) };
      if (el.kind === "rect") {
        const r = Math.min(el.cornerRadius, el.width / 2, el.height / 2);
        return { ...base, type: "Rect", ...geometry, ...size, rx: r, ry: r, fill, ...stroke };
      }
      if (el.kind === "ellipse") {
        return { ...base, type: "Ellipse", ...geometry, ...size, rx: round(el.width / 2), ry: round(el.height / 2), fill, ...stroke };
      }
      return { ...base, type: "Triangle", ...geometry, ...size, fill, ...stroke };
    }
    case "polygon":
      return { ...base, ...polygonObject(el, el.points.map(([x, y]) => ({ x, y })), el.fill, strokeProps(el)) };
    case "star":
      return { ...base, ...polygonObject(el, starPoints(el), el.fill, strokeProps(el)) };
    case "path": {
      const stroke = strokeProps(el);
      const [vw, vh] = el.viewBox ?? [el.width, el.height];
      const cmds = transformPath(parsePath(el.d), el.width / vw, el.height / vh);
      const inner = pathBounds(cmds);
      return {
        ...base,
        type: "Path",
        ...place(elementBox(el), inner, el.rotation, stroke.strokeWidth),
        width: round(inner.width),
        height: round(inner.height),
        path: pathToString(cmds),
        fill: paintToFabric(el.fill, inner.width, inner.height),
        ...stroke,
      };
    }
    case "line": {
      const cx = (el.x1 + el.x2) / 2;
      const cy = (el.y1 + el.y2) / 2;
      // Lines carry their direction in their points; `rotation` turns them about their midpoint.
      const p1 = rotate({ x: el.x1 - cx, y: el.y1 - cy }, el.rotation);
      const p2 = rotate({ x: el.x2 - cx, y: el.y2 - cy }, el.rotation);
      return {
        ...base,
        type: "Line",
        left: round(cx - (Math.abs(p2.x - p1.x) + el.strokeWidth) / 2),
        top: round(cy - (Math.abs(p2.y - p1.y) + el.strokeWidth) / 2),
        angle: 0,
        x1: round(p1.x),
        y1: round(p1.y),
        x2: round(p2.x),
        y2: round(p2.y),
        width: round(Math.abs(p2.x - p1.x)),
        height: round(Math.abs(p2.y - p1.y)),
        fill: null,
        stroke: el.stroke,
        strokeWidth: el.strokeWidth,
        strokeLineCap: el.lineCap,
        strokeDashArray: el.strokeDash?.length ? el.strokeDash : null,
      };
    }
    case "image": {
      const stroke = strokeProps(el);
      const g = imageGeometry(el);
      const box = elementBox(el);
      // fabric adds stroke to the unscaled size, then scales; so the stroke term is pre-scale.
      const geometry = place(box, g.inner, el.rotation, 0);
      const corner = rotate({ x: (-stroke.strokeWidth * g.scaleX) / 2, y: (-stroke.strokeWidth * g.scaleY) / 2 }, el.rotation);
      return {
        ...base,
        type: "Image",
        left: round(geometry.left + corner.x),
        top: round(geometry.top + corner.y),
        angle: geometry.angle,
        src: el.src,
        crossOrigin: "anonymous",
        width: round(g.width),
        height: round(g.height),
        cropX: round(g.cropX),
        cropY: round(g.cropY),
        scaleX: g.scaleX,
        scaleY: g.scaleY,
        ...stroke,
        ...(el.cornerRadius
          ? {
              clipPath: {
                type: "Rect",
                originX: "center",
                originY: "center",
                left: 0,
                top: 0,
                width: round(g.width),
                height: round(g.height),
                rx: el.cornerRadius / g.scaleX,
                ry: el.cornerRadius / g.scaleY,
                strokeWidth: 0,
              },
            }
          : {}),
      };
    }
    case "raw": {
      const object = { ...el.object };
      const from = serializedBox(object);
      object.left = round(Number(object.left ?? 0) + (el.x - from.x));
      object.top = round(Number(object.top ?? 0) + (el.y - from.y));
      object.opacity = el.opacity;
      object.visible = !el.hidden;
      object.id = el.id;
      if (el.name !== undefined) object.name = el.name;
      return object;
    }
  }
};


const translate = (object: Serialized, dx: number, dy: number): Serialized =>
  dx || dy ? { ...object, left: round(Number(object.left ?? 0) + dx), top: round(Number(object.top ?? 0) + dy) } : object;

/** The artboard mode a design was imported with, if any. */
export const artboardModeOf = (doc: DesignDoc): ArtboardMode | undefined => {
  const fabric = doc.meta?.fabric as { artboard?: ArtboardMode } | undefined;
  return fabric?.artboard;
};

/** A whole design as canvas JSON for `canvas.loadFromJSON()`. */
export const toFabricJSON = (doc: DesignDoc, options: ToFabricOptions = {}): FabricJSON => {
  const meta = (doc.meta?.fabric ?? {}) as { canvas?: Serialized; version?: string };
  const artboard = options.artboard ?? artboardModeOf(doc) ?? { mode: "background" };
  const version = options.version ?? meta.version ?? DEFAULT_VERSION;
  const { width, height, background } = doc.artboard;

  if (artboard.mode === "background") {
    return {
      ...(meta.canvas ?? {}),
      version,
      background: paintToFabric(background, width, height),
      objects: doc.elements.map(elementToFabric),
    };
  }

  const left = artboard.left ?? 0;
  const top = artboard.top ?? 0;
  const board: Serialized = {
    selectable: false,
    hasControls: false,
    evented: false,
    ...(artboard.props ?? {}),
    type: "Rect",
    name: artboard.name ?? "clip",
    originX: "left",
    originY: "top",
    left,
    top,
    width,
    height,
    scaleX: 1,
    scaleY: 1,
    angle: 0,
    strokeWidth: 0,
    fill: paintToFabric(background, width, height),
  };
  return {
    ...(meta.canvas ?? {}),
    version,
    objects: [board, ...doc.elements.map((el) => translate(elementToFabric(el), left, top))],
  };
};
