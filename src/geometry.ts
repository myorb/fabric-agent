import type { Element } from "./schema.js";

export type Point = { x: number; y: number };
export type Box = { x: number; y: number; width: number; height: number };

export const toRad = (deg: number) => (deg * Math.PI) / 180;
export const toDeg = (rad: number) => (rad * 180) / Math.PI;

export const rotate = (p: Point, deg: number): Point => {
  if (!deg) return p;
  const r = toRad(deg);
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return { x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos };
};

/** Rounds to 2 decimals and turns -0 into 0, so output stays short for the model. */
export const round = (n: number) => {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
};

/** fabric origin value as a fraction of the box: left/top = 0, center = 0.5, right/bottom = 1. */
export const originFraction = (origin: unknown): number => {
  if (typeof origin === "number") return origin;
  if (origin === "center") return 0.5;
  if (origin === "right" || origin === "bottom") return 1;
  return 0;
};

export const boundsOfPoints = (points: Point[]): Box => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
};

export const center = (b: Box): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

/** Axis-aligned bounds of a box rotated about its own center. */
export const rotatedBounds = (b: Box, deg: number): Box => {
  if (!deg) return b;
  const c = center(b);
  const corners = [
    { x: -b.width / 2, y: -b.height / 2 },
    { x: b.width / 2, y: -b.height / 2 },
    { x: b.width / 2, y: b.height / 2 },
    { x: -b.width / 2, y: b.height / 2 },
  ].map((p) => {
    const r = rotate(p, deg);
    return { x: c.x + r.x, y: c.y + r.y };
  });
  return boundsOfPoints(corners);
};

export const intersection = (a: Box, b: Box): Box | null => {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.width, b.x + b.width);
  const btm = Math.min(a.y + a.height, b.y + b.height);
  return r > x && btm > y ? { x, y, width: r - x, height: btm - y } : null;
};

export const area = (b: Box | null) => (b ? b.width * b.height : 0);

export const contains = (outer: Box, inner: Box, tolerance = 0.5) =>
  inner.x >= outer.x - tolerance &&
  inner.y >= outer.y - tolerance &&
  inner.x + inner.width <= outer.x + outer.width + tolerance &&
  inner.y + inner.height <= outer.y + outer.height + tolerance;

/**
 * Rough width of a string in a font, in px. Good enough to predict wrapping and overflow for
 * layout feedback; the editor measures exactly.
 */
export const estimateTextWidth = (text: string, fontSize: number, letterSpacing = 0, bold = false) => {
  let units = 0;
  for (const ch of text) {
    if (ch === " ") units += 0.28;
    else if (/[il.,:;'|!]/.test(ch)) units += 0.28;
    else if (/[mwMW@]/.test(ch)) units += 0.85;
    else if (/[A-Z0-9]/.test(ch)) units += 0.66;
    else units += 0.54;
  }
  const spacing = (letterSpacing / 1000) * fontSize * Math.max(0, [...text].length - 1);
  return units * fontSize * (bold ? 1.06 : 1) + spacing;
};

/** Lines a text box will wrap into, using `estimateTextWidth`. */
export const estimateTextLines = (el: Extract<Element, { kind: "text" }>): string[] => {
  const bold = typeof el.fontWeight === "number" ? el.fontWeight >= 600 : el.fontWeight === "bold";
  const lines: string[] = [];
  for (const paragraph of el.text.split("\n")) {
    const words = paragraph.split(/(\s+)/);
    let current = "";
    for (const word of words) {
      const candidate = current + word;
      if (current && estimateTextWidth(candidate.trimEnd(), el.fontSize, el.letterSpacing, bold) > el.width) {
        lines.push(current.trimEnd());
        current = word.trimStart();
      } else {
        current = candidate;
      }
    }
    lines.push(current.trimEnd());
  }
  return lines;
};

export const estimateTextHeight = (el: Extract<Element, { kind: "text" }>) => {
  const lines = estimateTextLines(el).length;
  // fabric: the last line has no extra leading; line height factor 1.13 is fabric's _fontSizeMult.
  return el.fontSize * 1.13 + Math.max(0, lines - 1) * el.fontSize * el.lineHeight * 1.13;
};

/** The element's unrotated box. Text height is estimated unless known. */
export const elementBox = (el: Element): Box => {
  switch (el.kind) {
    case "line": {
      const b = boundsOfPoints([
        { x: el.x1, y: el.y1 },
        { x: el.x2, y: el.y2 },
      ]);
      return { ...b, width: Math.max(b.width, el.strokeWidth), height: Math.max(b.height, el.strokeWidth) };
    }
    case "text":
      return { x: el.x, y: el.y, width: el.width, height: el.height ?? estimateTextHeight(el) };
    default:
      return { x: el.x, y: el.y, width: el.width, height: el.height };
  }
};

/** What the element covers on the artboard: its box, rotated. */
export const elementBounds = (el: Element): Box => rotatedBounds(elementBox(el), el.rotation);
