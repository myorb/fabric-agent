/** Minimal CSS color parsing for contrast checks and gradient conversion. */

export type RGBA = { r: number; g: number; b: number; a: number };

const NAMED: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  yellow: "#ffff00",
  orange: "#ffa500",
  purple: "#800080",
  pink: "#ffc0cb",
  gray: "#808080",
  grey: "#808080",
  navy: "#000080",
  teal: "#008080",
  transparent: "#00000000",
};

const hslToRgb = (h: number, s: number, l: number) => {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255) };
};

export const parseColor = (input: string | null | undefined): RGBA | null => {
  if (!input) return null;
  const value = input.trim().toLowerCase();
  const named = NAMED[value];
  if (named) return parseColor(named);
  let m = /^#([0-9a-f]{3,8})$/.exec(value);
  if (m) {
    let hex = m[1]!;
    if (hex.length === 3 || hex.length === 4) hex = [...hex].map((c) => c + c).join("");
    if (hex.length !== 6 && hex.length !== 8) return null;
    const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: hex.length === 8 ? n(6) / 255 : 1 };
  }
  m = /^rgba?\(([^)]+)\)$/.exec(value);
  if (m) {
    const parts = m[1]!.split(/[\s,/]+/).filter(Boolean);
    const num = (s: string | undefined, max: number) =>
      s === undefined ? undefined : s.endsWith("%") ? (parseFloat(s) / 100) * max : parseFloat(s);
    const [r, g, b] = [num(parts[0], 255), num(parts[1], 255), num(parts[2], 255)];
    if (r === undefined || g === undefined || b === undefined) return null;
    return { r, g, b, a: num(parts[3], 1) ?? 1 };
  }
  m = /^hsla?\(([^)]+)\)$/.exec(value);
  if (m) {
    const parts = m[1]!.split(/[\s,/]+/).filter(Boolean);
    const h = parseFloat(parts[0] ?? "0");
    const s = parseFloat(parts[1] ?? "0") / 100;
    const l = parseFloat(parts[2] ?? "0") / 100;
    const a = parts[3] === undefined ? 1 : parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
    return { ...hslToRgb(h, s, l), a };
  }
  return null;
};

const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");

export const formatColor = ({ r, g, b, a }: RGBA) =>
  a >= 1 ? `#${hex2(r)}${hex2(g)}${hex2(b)}` : `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${Math.round(a * 1000) / 1000})`;

export const withAlpha = (color: string, alpha: number) => {
  const c = parseColor(color);
  return c ? formatColor({ ...c, a: c.a * alpha }) : color;
};

/** Composites `top` over `bottom` (both may be translucent). */
export const blend = (top: RGBA, bottom: RGBA): RGBA => {
  const a = top.a + bottom.a * (1 - top.a);
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const mix = (t: number, b: number) => (t * top.a + b * bottom.a * (1 - top.a)) / a;
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a };
};

const channel = (c: number) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

export const luminance = ({ r, g, b }: RGBA) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

/** WCAG 2 contrast ratio, 1..21. */
export const contrastRatio = (a: RGBA, b: RGBA) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};
