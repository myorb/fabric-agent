# The design model

A design (`DesignDoc`) is an artboard and a list of elements:

```ts
type DesignDoc = {
  artboard: { width: number; height: number; background: Paint };
  elements: Element[]; // back to front: later elements draw on top
  meta?: Record<string, unknown>; // round-trip data; the model never sees it
};
```

It's defined with [zod](https://zod.dev) in [`src/schema.ts`](https://github.com/myorb/fabric-agent/blob/main/src/schema.ts). Validate any input with `parseDesign(input)`, which fills in defaults and throws a `ZodError` with paths on failure.

## Coordinates

- The origin `(0, 0)` is the artboard's **top-left**. Units are px.
- `x, y` is the top-left of the element's **unrotated** box; `width, height` is its size.
- `rotation` is in degrees, clockwise, about the **center** of the box, as CSS `transform: rotate()` does.
- Strokes are centered on the edge, as in SVG: a 100 px wide rect with a 4 px stroke covers 104 px.

This is the one rule a model needs. Internally every object is written to fabric with `originX: "left"`, `originY: "top"` and scale 1, and the library calculates the fabric position for you.

::: tip Lines are different
A `line` has no box. It's `x1, y1 → x2, y2`, and `rotation` turns it about its midpoint.
:::

## Ids

Every element has an `id`, unique within the design. Prefer meaningful ids (`headline`, `price-tag`). When an element is added without one, it gets `${kind}_${n}`: `text_1`, `rect_2`. Ids can't change; to rename, add a new element and remove the old one.

When you convert from fabric, objects that have an `id` keep it, and the rest get generated ids. fabric drops unknown keys when serializing, so call [`registerIdProperty()`](/guide/live-canvas#ids-on-fabric-objects) to keep ids on your canvas.

## Element kinds

| Kind | Geometry | Highlights |
|---|---|---|
| `text` | `x, y, width` | Wraps inside `width`; height follows the content |
| `rect` | box | `cornerRadius` |
| `ellipse` | box | Equal width and height makes a circle |
| `triangle` | box | Isosceles, pointing up |
| `star` | box | `spikes`, `innerRadius` |
| `polygon` | box | `points` relative to the box |
| `path` | box | SVG `d`, optional `viewBox` scaled to the box |
| `line` | `x1, y1, x2, y2` | `lineCap`, `strokeDash` |
| `image` | box | `fit`: cover, contain or fill; `crop`; `cornerRadius` |
| `raw` | box | A fabric object the model can't edit in detail: move, fade, hide, remove |

Every kind also has `name`, `rotation`, `opacity`, `shadow`, `locked` and `hidden`. All fields: [Elements reference](/reference/elements).

### Text height

A model sets the text box's `width`; its height follows the content, as in fabric's `Textbox`. Without a canvas, fabric-agent **estimates** the height from character widths (shown with `~` in outlines) and uses it for alignment and checks. Once text has been on a real canvas (via [`bindCanvas`](/guide/live-canvas)), the measured height is used instead. Changing the text, font size, width or spacing drops the old measured height.

## Paint

Anything filled takes a `Paint`:

```ts
"#2563eb"                     // any CSS color: hex, rgb(), hsl(), "transparent"
{ type: "linear", angle: 180, // CSS angles: 0 = bottom→top, 90 = left→right, 180 = top→bottom
  stops: [{ offset: 0, color: "#f97316" }, { offset: 1, color: "#db2777" }] }
{ type: "radial",             // from the center (offset 0) to the edge (offset 1)
  stops: [{ offset: 0, color: "#fff" }, { offset: 1, color: "#0000" }] }
```

Linear gradients follow the CSS rule that the corners get the first and last colors, at any angle and box shape.

## Raw elements

Anything fabric-agent doesn't model (groups, skewed objects, polylines, partial circles, custom classes) becomes a `raw` element. It keeps the original fabric object (`object`) and its class (`fabricType`), and reports its box so layout and checks still work. Only `x`, `y`, `opacity`, `hidden`, `locked` and `name` can change; moving it shifts the original object.

## Properties the model doesn't see

When you import fabric JSON, properties the model doesn't cover (per-character text styles, image filters, your app's custom keys) are kept in an element's `fabricProps` and written back on export. Tool schemas and outlines leave them out, so the model can't see or overwrite them.
