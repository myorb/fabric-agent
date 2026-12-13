import { boundsOfPoints, type Box, type Point } from "./geometry.js";

/**
 * A small SVG path toolkit: parse to absolute commands, measure, transform, serialize. Enough to
 * place paths exactly in fabric without importing fabric.
 */

export type PathCommand =
  | { c: "M" | "L" | "T"; v: [number, number] }
  | { c: "C"; v: [number, number, number, number, number, number] }
  | { c: "Q"; v: [number, number, number, number] }
  | { c: "A"; v: [number, number, number, number, number, number, number] }
  | { c: "Z"; v: [] };

const ARITY: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/;

type Segment = { cmd: string; args: number[] };

const tokenize = (d: string): Segment[] => {
  const out: Segment[] = [];
  let i = 0;
  let seg: Segment | null = null;
  while (i < d.length) {
    const ch = d[i]!;
    if (/[\s,]/.test(ch)) {
      i++;
      continue;
    }
    if (/[MmZzLlHhVvCcSsQqTtAa]/.test(ch)) {
      seg = { cmd: ch, args: [] };
      out.push(seg);
      i++;
      continue;
    }
    if (!seg) throw new Error(`Path data must start with a command, found "${ch}"`);
    const upper = seg.cmd.toUpperCase();
    const slot = seg.args.length % 7;
    if (upper === "A" && (slot === 3 || slot === 4) && (ch === "0" || ch === "1")) {
      seg.args.push(ch === "1" ? 1 : 0); // arc flags may be written without separators
      i++;
      continue;
    }
    const m = NUMBER.exec(d.slice(i));
    if (!m) throw new Error(`Unexpected "${ch}" in path data at ${i}`);
    seg.args.push(Number(m[0]));
    i += m[0].length;
  }
  return out;
};

/** Parses SVG path data into absolute M/L/C/Q/A/Z commands (H, V, S and T are expanded). */
export const parsePath = (d: string): PathCommand[] => {
  const out: PathCommand[] = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let lastCtrl: Point | null = null;
  let lastQuad: Point | null = null;

  for (const { cmd, args } of tokenize(d)) {
    const upper = cmd.toUpperCase();
    const rel = cmd !== upper;
    const arity = ARITY[upper]!;
    if (arity === 0) {
      out.push({ c: "Z", v: [] });
      x = startX;
      y = startY;
      lastCtrl = lastQuad = null;
      continue;
    }
    if (args.length === 0 || args.length % arity !== 0) {
      throw new Error(`"${cmd}" expects a multiple of ${arity} numbers, got ${args.length}`);
    }
    for (let k = 0; k < args.length; k += arity) {
      const a = args.slice(k, k + arity) as number[];
      const op = upper === "M" && k > 0 ? "L" : upper; // extra M pairs are line-tos
      const ox = rel ? x : 0;
      const oy = rel ? y : 0;
      let ctrl: Point | null = null;
      let quad: Point | null = null;
      switch (op) {
        case "M":
          x = a[0]! + ox;
          y = a[1]! + oy;
          startX = x;
          startY = y;
          out.push({ c: "M", v: [x, y] });
          break;
        case "L":
          x = a[0]! + ox;
          y = a[1]! + oy;
          out.push({ c: "L", v: [x, y] });
          break;
        case "H":
          x = a[0]! + ox;
          out.push({ c: "L", v: [x, y] });
          break;
        case "V":
          y = a[0]! + oy;
          out.push({ c: "L", v: [x, y] });
          break;
        case "C": {
          const v: [number, number, number, number, number, number] = [
            a[0]! + ox, a[1]! + oy, a[2]! + ox, a[3]! + oy, a[4]! + ox, a[5]! + oy,
          ];
          out.push({ c: "C", v });
          ctrl = { x: v[2], y: v[3] };
          x = v[4];
          y = v[5];
          break;
        }
        case "S": {
          const c1 = lastCtrl ? { x: 2 * x - lastCtrl.x, y: 2 * y - lastCtrl.y } : { x, y };
          const v: [number, number, number, number, number, number] = [
            c1.x, c1.y, a[0]! + ox, a[1]! + oy, a[2]! + ox, a[3]! + oy,
          ];
          out.push({ c: "C", v });
          ctrl = { x: v[2], y: v[3] };
          x = v[4];
          y = v[5];
          break;
        }
        case "Q": {
          const v: [number, number, number, number] = [a[0]! + ox, a[1]! + oy, a[2]! + ox, a[3]! + oy];
          out.push({ c: "Q", v });
          quad = { x: v[0], y: v[1] };
          x = v[2];
          y = v[3];
          break;
        }
        case "T": {
          const q: Point = lastQuad ? { x: 2 * x - lastQuad.x, y: 2 * y - lastQuad.y } : { x, y };
          x = a[0]! + ox;
          y = a[1]! + oy;
          out.push({ c: "Q", v: [q.x, q.y, x, y] });
          quad = q;
          break;
        }
        case "A":
          x = a[5]! + ox;
          y = a[6]! + oy;
          out.push({ c: "A", v: [a[0]!, a[1]!, a[2]!, a[3]!, a[4]!, x, y] });
          break;
      }
      lastCtrl = ctrl;
      lastQuad = quad;
    }
  }
  return out;
};

const fmt = (n: number) => String(Math.round(n * 1000) / 1000);

export const pathToString = (cmds: PathCommand[]) =>
  cmds.map((cmd) => (cmd.v.length ? `${cmd.c} ${cmd.v.map(fmt).join(" ")}` : cmd.c)).join(" ");

/** Samples an SVG arc (endpoint parameterization, SVG spec F.6.5) into points. */
const sampleArc = (from: Point, v: [number, number, number, number, number, number, number], steps = 24): Point[] => {
  let [rx, ry] = [Math.abs(v[0]), Math.abs(v[1])];
  const phi = (v[2] * Math.PI) / 180;
  const [large, sweep, x2, y2] = [v[3], v[4], v[5], v[6]];
  if (rx === 0 || ry === 0) return [{ x: x2, y: y2 }];
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (from.x - x2) / 2;
  const dy = (from.y - y2) / 2;
  const x1p = cos * dx + sin * dy;
  const y1p = -sin * dx + cos * dy;
  const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * y1p) / ry;
  const cyp = (-coef * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (from.x + x2) / 2;
  const cy = sin * cxp + cos * cyp + (from.y + y2) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const theta1 = angle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let delta = angle((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  const pts: Point[] = [];
  for (let i = 1; i <= steps; i++) {
    const t = theta1 + (delta * i) / steps;
    const px = rx * Math.cos(t);
    const py = ry * Math.sin(t);
    pts.push({ x: cos * px - sin * py + cx, y: sin * px + cos * py + cy });
  }
  return pts;
};

/** Points along the path, dense enough for an accurate bounding box. */
export const samplePath = (cmds: PathCommand[], steps = 16): Point[] => {
  const pts: Point[] = [];
  let cur: Point = { x: 0, y: 0 };
  let start: Point = cur;
  for (const cmd of cmds) {
    switch (cmd.c) {
      case "M":
        cur = start = { x: cmd.v[0], y: cmd.v[1] };
        pts.push(cur);
        break;
      case "L":
      case "T":
        cur = { x: cmd.v[0], y: cmd.v[1] };
        pts.push(cur);
        break;
      case "C": {
        const [x1, y1, x2, y2, x, y] = cmd.v;
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          const u = 1 - t;
          pts.push({
            x: u * u * u * cur.x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x,
            y: u * u * u * cur.y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y,
          });
        }
        cur = { x, y };
        break;
      }
      case "Q": {
        const [x1, y1, x, y] = cmd.v;
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          const u = 1 - t;
          pts.push({ x: u * u * cur.x + 2 * u * t * x1 + t * t * x, y: u * u * cur.y + 2 * u * t * y1 + t * t * y });
        }
        cur = { x, y };
        break;
      }
      case "A":
        pts.push(...sampleArc(cur, cmd.v));
        cur = { x: cmd.v[5], y: cmd.v[6] };
        break;
      case "Z":
        cur = start;
        break;
    }
  }
  return pts;
};

/** Parameters in (0, 1) where a quadratic/cubic Bézier coordinate has a local extreme. */
const cubicExtrema = (p0: number, p1: number, p2: number, p3: number): number[] => {
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  if (Math.abs(a) < 1e-12) return Math.abs(b) < 1e-12 ? [] : [-c / b];
  const disc = b * b - 4 * a * c;
  if (disc < 0) return [];
  const sq = Math.sqrt(disc);
  return [(-b + sq) / (2 * a), (-b - sq) / (2 * a)];
};

const cubicAt = (p0: number, p1: number, p2: number, p3: number, t: number) => {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
};

/** Exact bounds for lines and Béziers; arcs are sampled finely. */
export const pathBounds = (cmds: PathCommand[]): Box => {
  const pts: Point[] = [];
  let cur: Point = { x: 0, y: 0 };
  let start: Point = cur;
  for (const cmd of cmds) {
    if (cmd.c === "Z") {
      cur = start;
      continue;
    }
    if (cmd.c === "M") start = { x: cmd.v[0], y: cmd.v[1] };
    if (cmd.c === "C" || cmd.c === "Q") {
      const [x1, y1, x2, y2, x, y] =
        cmd.c === "C"
          ? cmd.v
          : // elevate the quadratic to a cubic
            [cur.x + (2 / 3) * (cmd.v[0] - cur.x), cur.y + (2 / 3) * (cmd.v[1] - cur.y), cmd.v[2] + (2 / 3) * (cmd.v[0] - cmd.v[2]), cmd.v[3] + (2 / 3) * (cmd.v[1] - cmd.v[3]), cmd.v[2], cmd.v[3]];
      const ts = [...cubicExtrema(cur.x, x1, x2, x), ...cubicExtrema(cur.y, y1, y2, y)].filter((t) => t > 0 && t < 1);
      for (const t of ts) pts.push({ x: cubicAt(cur.x, x1, x2, x, t), y: cubicAt(cur.y, y1, y2, y, t) });
      pts.push(cur, { x, y });
      cur = { x, y };
      continue;
    }
    if (cmd.c === "A") {
      pts.push(cur, ...sampleArc(cur, cmd.v, 90));
      cur = { x: cmd.v[5], y: cmd.v[6] };
      continue;
    }
    cur = { x: cmd.v[0], y: cmd.v[1] };
    pts.push(cur);
  }
  return boundsOfPoints(pts);
};

/** Applies x' = x*sx + dx, y' = y*sy + dy to every coordinate. Arc radii scale with |sx|, |sy|. */
export const transformPath = (cmds: PathCommand[], sx: number, sy: number, dx = 0, dy = 0): PathCommand[] =>
  cmds.map((cmd): PathCommand => {
    const X = (n: number) => n * sx + dx;
    const Y = (n: number) => n * sy + dy;
    switch (cmd.c) {
      case "Z":
        return cmd;
      case "A": {
        const [rx, ry, rot, large, sweep, x, y] = cmd.v;
        // A mirrored axis reverses the sweep direction.
        const flip = sx * sy < 0;
        return { c: "A", v: [rx * Math.abs(sx), ry * Math.abs(sy), rot, large, flip ? 1 - sweep : sweep, X(x), Y(y)] };
      }
      case "C": {
        const v = cmd.v;
        return { c: "C", v: [X(v[0]), Y(v[1]), X(v[2]), Y(v[3]), X(v[4]), Y(v[5])] };
      }
      case "Q": {
        const v = cmd.v;
        return { c: "Q", v: [X(v[0]), Y(v[1]), X(v[2]), Y(v[3])] };
      }
      default:
        return { c: cmd.c, v: [X(cmd.v[0]), Y(cmd.v[1])] };
    }
  });

/** fabric serializes paths as arrays like ["M", 0, 0]. Accepts either form. */
export const pathFromFabric = (path: unknown): PathCommand[] => {
  if (typeof path === "string") return parsePath(path);
  if (Array.isArray(path)) {
    return parsePath(path.map((seg) => (Array.isArray(seg) ? seg.join(" ") : String(seg))).join(" "));
  }
  return [];
};
