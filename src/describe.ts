import { elementBox, estimateTextLines, round } from "./geometry.js";
import type { DesignDoc, Element, Paint } from "./schema.js";

/**
 * Compact text summaries of a design for a model's context: one line per element, ids first,
 * coordinates rounded. Far fewer tokens than fabric JSON, and it says what the model needs to
 * reason about layout.
 */

export const describePaint = (p: Paint | undefined): string => {
  if (p === undefined) return "none";
  if (typeof p === "string") return p;
  const stops = p.stops.map((s) => s.color).join("→");
  return p.type === "linear" ? `linear-gradient(${round(p.angle)}°, ${stops})` : `radial-gradient(${stops})`;
};

const quote = (s: string, max = 80) => {
  const flat = s.replace(/\n/g, "⏎");
  return JSON.stringify(flat.length > max ? `${flat.slice(0, max - 1)}…` : flat);
};

const at = (x: number, y: number, w: number, h: number, approxH = false) =>
  `at (${round(x)}, ${round(y)}) size ${round(w)}x${approxH ? "~" : ""}${round(h)}`;

const stroke = (el: { stroke?: string | undefined; strokeWidth?: number | undefined; strokeDash?: number[] | undefined }) =>
  el.stroke ? `, stroke ${el.stroke} ${el.strokeWidth ?? 1}px${el.strokeDash?.length ? " dashed" : ""}` : "";

export const describeElement = (el: Element): string => {
  const flags = [
    el.rotation ? `rotated ${round(el.rotation)}°` : "",
    el.opacity < 1 ? `opacity ${round(el.opacity)}` : "",
    el.shadow ? "shadow" : "",
    el.hidden ? "HIDDEN" : "",
    el.locked ? "locked" : "",
  ].filter(Boolean);
  const tail = (flags.length ? `, ${flags.join(", ")}` : "") + (el.name && el.name !== el.id ? ` (layer "${el.name}")` : "");
  const id = `[${el.id}]`;

  switch (el.kind) {
    case "text": {
      const box = elementBox(el);
      const lines = estimateTextLines(el).length;
      const style = [
        `${el.fontFamily} ${round(el.fontSize)}px`,
        el.fontWeight !== 400 && el.fontWeight !== "normal" ? `weight ${el.fontWeight}` : "",
        el.fontStyle === "italic" ? "italic" : "",
        `color ${describePaint(el.color)}`,
        `align ${el.align}`,
        el.lineHeight !== 1.2 ? `line-height ${el.lineHeight}` : "",
        el.letterSpacing ? `spacing ${el.letterSpacing}` : "",
        el.underline ? "underline" : "",
        el.textBackground ? `highlight ${el.textBackground}` : "",
      ].filter(Boolean);
      return `${id} text ${quote(el.text)} ${at(box.x, box.y, box.width, box.height, el.height === undefined)}, ${lines} line${lines === 1 ? "" : "s"}; ${style.join(", ")}${stroke(el)}${tail}`;
    }
    case "rect":
      return `${id} rect ${at(el.x, el.y, el.width, el.height)}, fill ${describePaint(el.fill)}${el.cornerRadius ? `, radius ${round(el.cornerRadius)}` : ""}${stroke(el)}${tail}`;
    case "ellipse":
      return `${id} ${el.width === el.height ? "circle" : "ellipse"} ${at(el.x, el.y, el.width, el.height)}, fill ${describePaint(el.fill)}${stroke(el)}${tail}`;
    case "triangle":
      return `${id} triangle ${at(el.x, el.y, el.width, el.height)}, fill ${describePaint(el.fill)}${stroke(el)}${tail}`;
    case "star":
      return `${id} star(${el.spikes}) ${at(el.x, el.y, el.width, el.height)}, fill ${describePaint(el.fill)}${stroke(el)}${tail}`;
    case "polygon":
      return `${id} polygon(${el.points.length} pts) ${at(el.x, el.y, el.width, el.height)}, fill ${describePaint(el.fill)}${stroke(el)}${tail}`;
    case "path":
      return `${id} path ${at(el.x, el.y, el.width, el.height)}, fill ${describePaint(el.fill)}${stroke(el)}, d=${quote(el.d, 60)}${tail}`;
    case "line":
      return `${id} line (${round(el.x1)}, ${round(el.y1)}) → (${round(el.x2)}, ${round(el.y2)}), ${el.stroke} ${el.strokeWidth}px${el.strokeDash?.length ? " dashed" : ""}${tail}`;
    case "image":
      return `${id} image ${at(el.x, el.y, el.width, el.height)}, ${el.crop ? "cropped" : el.fit}, src ${quote(el.src.startsWith("data:") ? `${el.src.slice(0, 30)}…` : el.src, 70)}${el.cornerRadius ? `, radius ${el.cornerRadius}` : ""}${tail}`;
    case "raw":
      return `${id} ${el.fabricType} (not editable here; can move, fade, hide or remove) ${at(el.x, el.y, el.width, el.height)}${tail}`;
  }
};

export type DescribeOptions = {
  /** Only these elements (the header is still included). */
  ids?: string[];
};

/** A readable outline of the whole design, back to front. */
export const describeDesign = (doc: DesignDoc, options: DescribeOptions = {}): string => {
  const wanted = options.ids ? new Set(options.ids) : null;
  const lines = [
    `Artboard ${doc.artboard.width}x${doc.artboard.height}, background ${describePaint(doc.artboard.background)}. Coordinates are px from the artboard's top-left.`,
    `${doc.elements.length} element${doc.elements.length === 1 ? "" : "s"}, listed back to front (later ones draw on top):`,
  ];
  doc.elements.forEach((el, i) => {
    if (!wanted || wanted.has(el.id)) lines.push(`${i + 1}. ${describeElement(el)}`);
  });
  if (!doc.elements.length) lines.push("(empty)");
  return lines.join("\n");
};

/** The design as JSON without internal round-trip data, for models that prefer JSON. */
export const designForModel = (doc: DesignDoc, options: DescribeOptions = {}) => {
  const wanted = options.ids ? new Set(options.ids) : null;
  return {
    artboard: doc.artboard,
    elements: doc.elements
      .filter((el) => !wanted || wanted.has(el.id))
      .map((el) => {
        const { fabricProps: _f, ...rest } = el;
        if (rest.kind === "raw") {
          const { object: _o, ...summary } = rest;
          return summary;
        }
        return rest;
      }),
  };
};
