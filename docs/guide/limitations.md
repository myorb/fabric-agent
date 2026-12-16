# Known limitations

This page lists what the design model can't edit, so you can judge fit before you build on it. It describes the current behavior of the converter.

## What becomes a `raw` element

`fromFabricJSON` never throws on an unusual object. If it can't map an object to a typed element, it keeps the original fabric object as a `raw` element. These are all the cases:

| fabric object | Why | What the model can still do |
|---|---|---|
| Any object with `skewX` or `skewY` other than 0 | The model has no skew | Move, fade, hide, lock, rename, remove |
| `Group` | Groups are not modeled; there is no editing inside them | Same |
| `Polyline` | Only closed `Polygon` is modeled | Same |
| `Circle` with `startAngle` other than 0 or `endAngle` other than 0 or 360 | A partial circle (an arc) is not an `ellipse` | Same |
| `Rect`, `Circle`, `Ellipse`, `Triangle`, `Polygon` or `Path` whose width or height is 0 or less | A shape with no area has no box to edit | Same |
| `Polygon` with fewer than 3 points | Not a valid polygon | Same |
| `Path` whose `path` data can't be parsed, or has no commands | The model needs commands it can read | Same |
| `Image` without a `src` (or with zero size) | There is nothing to point the model at | Same |
| `Image` whose `clipPath` is not a `Rect` | Only a rect clip maps to `cornerRadius` | Same |
| Any other class (custom subclasses, and so on) | Unknown type | Same |

A `raw` element reports its box, so layout and [checks](/guide/checks) still see it. It can change only `x`, `y`, `opacity`, `hidden`, `locked` and `name`, or be removed. Everything else is written back verbatim. See [Raw elements](/guide/design-model#raw-elements).

## What the model does not see

Properties the model doesn't cover are kept in `fabricProps` and written back on export. That includes per-character text `styles`, image `filters` and your own custom keys. They survive a round trip, but they are left out of tool schemas and outlines. The model can't read, edit or reset them. Properties equal to fabric's defaults are dropped to keep designs small.

## Text measurement is an estimate

fabric-agent has no font engine. Text height and line count are estimated from the font size, weight, letter spacing and box width, and outlines mark such sizes with `~` (for example `size 400x~96`). The [design checks](/guide/checks) that depend on text size, such as a word too wide for its box or overlapping texts, are hints, not proofs. Real wrapping depends on the font your editor loads, so render the result before you rely on a tight layout.

## Rendering

- **Fonts.** The model can set any `fontFamily`. With node-canvas, register the fonts with `registerFont` before rendering, or text uses a fallback font. See [Rendering](/guide/rendering).
- **Images with `cover` or `contain`.** The converter needs `naturalWidth` and `naturalHeight` to compute the crop. Without them it draws the image at 1:1 into the box, and `bindCanvas` corrects it after the image loads. See [Live canvas](/guide/live-canvas).

## Not supported

- One canvas per document. There is no multi-page model.
- No editing inside groups: a `Group` is one `raw` element.
- No skew, no arcs, and no polylines as editable shapes (see the table above).
- Per-character text styling and image filters can't be set by the model.

Found a canvas that converts badly? [Open an issue with the JSON](https://github.com/myorb/fabric-agent/issues).
