import { originFraction, rotate, round, type Box, type Point } from "./geometry.js";

type Serialized = Record<string, unknown>;
const num = (v: unknown, fallback = 0) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);


export type Frame = { center: Point; angle: number; sx: number; sy: number; width: number; height: number; strokeWidth: number };

/** Where a serialized object sits: center, rotation, scale and unscaled size. */
export const frameOf = (o: Serialized): Frame => {
  const sx = Math.abs(num(o.scaleX, 1)) || 1;
  const sy = Math.abs(num(o.scaleY, 1)) || 1;
  const width = num(o.width);
  const height = num(o.height);
  const strokeWidth = num(o.strokeWidth, 1);
  const angle = num(o.angle);
  const uniform = o.strokeUniform === true;
  const dimW = uniform ? width * sx + strokeWidth : (width + strokeWidth) * sx;
  const dimH = uniform ? height * sy + strokeWidth : (height + strokeWidth) * sy;
  const ox = originFraction(o.originX ?? "left");
  const oy = originFraction(o.originY ?? "top");
  const offset = rotate({ x: (0.5 - ox) * dimW, y: (0.5 - oy) * dimH }, angle);
  return { center: { x: num(o.left) + offset.x, y: num(o.top) + offset.y }, angle, sx, sy, width, height, strokeWidth };
};

export const boxAround = (c: Point, w: number, h: number): Box => ({ x: round(c.x - w / 2), y: round(c.y - h / 2), width: round(w), height: round(h) });

/** The unrotated geometric box of any serialized object (stroke excluded). */
export const serializedBox = (o: Serialized): Box => {
  const f = frameOf(o);
  return boxAround(f.center, f.width * f.sx, f.height * f.sy);
};


