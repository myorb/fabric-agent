import { blend, contrastRatio, parseColor, type RGBA } from "./color.js";
import { area, contains, elementBounds, estimateTextWidth, intersection, round, type Box } from "./geometry.js";
import type { DesignDoc, Element, Paint } from "./schema.js";

/**
 * Design checks a model can act on: each issue names the elements involved and says what to
 * change. Heuristic by nature (text is measured by estimate), so they are hints, not proofs.
 */

export type Severity = "error" | "warning" | "info";
export type Issue = { severity: Severity; code: string; ids: string[]; message: string };

export type LintOptions = {
  /** Minimum readable font size in px. Default: 2% of the artboard's shorter side, at least 12. */
  minFontSize?: number;
  /** Only report issues touching these ids (others are still used as context). */
  ids?: string[];
  /** Skip these checks by code. */
  ignore?: string[];
};

/** A representative solid color for a paint (gradients: average of stops). */
const paintColor = (p: Paint | undefined): RGBA | null => {
  if (p === undefined) return null;
  if (typeof p === "string") return parseColor(p);
  const colors = p.stops.map((s) => parseColor(s.color)).filter((c): c is RGBA => c !== null);
  if (!colors.length) return null;
  const avg = (k: keyof RGBA) => colors.reduce((s, c) => s + c[k], 0) / colors.length;
  return { r: avg("r"), g: avg("g"), b: avg("b"), a: avg("a") };
};

const fillOf = (el: Element): Paint | undefined => {
  switch (el.kind) {
    case "rect":
    case "ellipse":
    case "triangle":
    case "polygon":
    case "star":
    case "path":
      return el.fill;
    default:
      return undefined;
  }
};

const isBold = (w: number | "normal" | "bold") => (typeof w === "number" ? w >= 600 : w === "bold");

/** What color is behind a point, compositing filled shapes below `index` over the background. */
const backdropAt = (doc: DesignDoc, index: number, box: Box): { color: RGBA | null; overImage: boolean } => {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const probe = { x: cx - 1, y: cy - 1, width: 2, height: 2 };
  const layers: Element[] = [];
  for (let i = index - 1; i >= 0; i--) {
    const el = doc.elements[i]!;
    if (el.hidden || el.opacity === 0) continue;
    if (!intersection(elementBounds(el), probe)) continue;
    if (el.kind === "image" || el.kind === "raw") return { color: null, overImage: el.kind === "image" };
    if (fillOf(el) === undefined) continue;
    layers.push(el);
    const c = paintColor(fillOf(el));
    if (c && c.a * el.opacity >= 0.99) break;
  }
  let color = paintColor(doc.artboard.background) ?? { r: 255, g: 255, b: 255, a: 1 };
  if (color.a < 1) color = blend(color, { r: 255, g: 255, b: 255, a: 1 });
  for (const el of layers.reverse()) {
    const c = paintColor(fillOf(el));
    if (c) color = blend({ ...c, a: c.a * el.opacity }, color);
  }
  return { color, overImage: false };
};

export const lintDesign = (doc: DesignDoc, options: LintOptions = {}): Issue[] => {
  const issues: Issue[] = [];
  const board: Box = { x: 0, y: 0, width: doc.artboard.width, height: doc.artboard.height };
  const minFont = options.minFontSize ?? Math.max(12, Math.round(Math.min(board.width, board.height) * 0.02));
  const ignore = new Set(options.ignore ?? []);
  const add = (issue: Issue) => {
    if (!ignore.has(issue.code)) issues.push(issue);
  };

  const seen = new Map<string, number>();
  for (const el of doc.elements) seen.set(el.id, (seen.get(el.id) ?? 0) + 1);
  for (const [id, count] of seen) {
    if (count > 1) add({ severity: "error", code: "duplicate-id", ids: [id], message: `${count} elements share id "${id}". Ids must be unique.` });
  }

  const bounds = doc.elements.map(elementBounds);

  doc.elements.forEach((el, i) => {
    const b = bounds[i]!;
    if (el.hidden) return;

    if (!intersection(b, board)) {
      add({ severity: "error", code: "off-artboard", ids: [el.id], message: `"${el.id}" is entirely outside the ${board.width}x${board.height} artboard (bounds ${round(b.x)}, ${round(b.y)}, ${round(b.width)}x${round(b.height)}), so it won't be seen.` });
    } else if (!contains(board, b)) {
      const coversBoard = area(intersection(b, board)) >= area(board) * 0.5;
      if (el.kind === "text") {
        add({ severity: "warning", code: "text-clipped", ids: [el.id], message: `Text "${el.id}" extends past the artboard edge (bounds ${round(b.x)}, ${round(b.y)}, ${round(b.width)}x${round(b.height)}); it will be cut off. Move it in or narrow it.` });
      } else if (!coversBoard) {
        add({ severity: "info", code: "bleeds", ids: [el.id], message: `"${el.id}" bleeds off the artboard edge. Fine if intended.` });
      }
    }

    if (el.opacity === 0) add({ severity: "info", code: "invisible", ids: [el.id], message: `"${el.id}" has opacity 0.` });

    if (el.kind !== "text") return;

    if (!el.text.trim()) {
      add({ severity: "warning", code: "empty-text", ids: [el.id], message: `Text "${el.id}" is empty.` });
      return;
    }
    if (el.fontSize < minFont) {
      add({ severity: "warning", code: "small-text", ids: [el.id], message: `Text "${el.id}" is ${el.fontSize}px; below ${minFont}px it is hard to read at this artboard size.` });
    }
    const bold = isBold(el.fontWeight);
    const widest = el.text
      .split(/\s+/)
      .reduce((max, word) => (estimateTextWidth(word, el.fontSize, el.letterSpacing, bold) > estimateTextWidth(max, el.fontSize, el.letterSpacing, bold) ? word : max), "");
    const widestPx = estimateTextWidth(widest, el.fontSize, el.letterSpacing, bold);
    if (widestPx > el.width * 1.02) {
      add({ severity: "warning", code: "word-too-wide", ids: [el.id], message: `In "${el.id}", the word "${widest}" (~${Math.round(widestPx)}px) is wider than the ${el.width}px box and will overflow. Widen the box or reduce fontSize.` });
    }

    const fg = paintColor(el.color);
    const { color: bg, overImage } = backdropAt(doc, i, b);
    if (overImage && !el.shadow && !el.stroke && !el.textBackground) {
      add({ severity: "info", code: "text-over-image", ids: [el.id], message: `Text "${el.id}" sits on an image; contrast can't be checked. A shadow, a dark overlay or textBackground keeps it readable.` });
    } else if (fg && bg) {
      const ratio = contrastRatio(blend({ ...fg, a: fg.a * el.opacity }, bg), bg);
      const large = el.fontSize >= 24 || (bold && el.fontSize >= 18.66);
      const needed = large ? 3 : 4.5;
      if (ratio < needed) {
        add({ severity: "warning", code: "low-contrast", ids: [el.id], message: `Text "${el.id}" has contrast ${ratio.toFixed(2)}:1 against its backdrop (needs ${needed}:1 for ${large ? "large" : "body"} text). Use a lighter or darker color.` });
      }
    }

    doc.elements.forEach((other, j) => {
      if (j <= i || other.kind !== "text" || other.hidden) return;
      const overlap = area(intersection(b, bounds[j]!));
      const smaller = Math.min(area(b), area(bounds[j]!));
      if (smaller > 0 && overlap / smaller > 0.15) {
        add({ severity: "warning", code: "text-overlap", ids: [el.id, other.id], message: `Texts "${el.id}" and "${other.id}" overlap (${Math.round((overlap / smaller) * 100)}% of the smaller). Move one or reduce sizes. Text height is estimated.` });
      }
    });
  });

  if (options.ids) {
    const wanted = new Set(options.ids);
    return issues.filter((issue) => issue.ids.some((id) => wanted.has(id)));
  }
  return issues;
};

export const formatIssues = (issues: Issue[]) =>
  issues.length ? issues.map((i) => `- ${i.severity.toUpperCase()} ${i.code}: ${i.message}`).join("\n") : "No issues found.";
