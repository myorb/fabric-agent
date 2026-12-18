# Converting fabric JSON

`toFabricJSON` and `fromFabricJSON` convert between a design and fabric's serialized form. Neither imports fabric.

```ts
import { fromFabricJSON, toFabricJSON } from "@myorb/fabric-agent";

const doc = fromFabricJSON(canvas.toJSON(), { width: 1080, height: 1080 });
await canvas.loadFromJSON(toFabricJSON(doc));
```

## Design → fabric

```ts
toFabricJSON(doc, options?): { version, objects, background?, ... }
elementToFabric(element): Record<string, unknown>   // one object, for util.enlivenObjects
```

Every object is written with:

- `originX: "left"`, `originY: "top"`, `scaleX: 1`, `scaleY: 1` (images excepted), so it lands in the same place whatever origin defaults your app configured;
- its `id` (and `name` if set);
- `strokeWidth: 0` when there is no stroke, because fabric adds stroke width to the box even when `stroke` is null;
- gradients in `percentage` units, so they keep the same look if the object is resized.

Options:

| Option | Default | Meaning |
|---|---|---|
| `artboard` | what the design was imported with, else `{ mode: "background" }` | Where the artboard background goes; see below |
| `version` | imported version, else `"7.4.0"` | The `version` field written into the JSON |

## fabric → design

```ts
fromFabricJSON(json, options?): DesignDoc
elementFromFabric(object, id): Element
```

`json` can be canvas JSON (`canvas.toJSON()`, a saved project), a JSON string, or a plain array of serialized objects. It reads any origin, scale, rotation and stroke, and turns them into the design's boxes.

| fabric class | Becomes |
|---|---|
| `Textbox`, `IText`, `Text` | `text` (scaled text: the font size is scaled) |
| `Rect` | `rect` |
| `Circle`, `Ellipse` | `ellipse` (a partial circle becomes `raw`) |
| `Triangle` | `triangle` |
| `Polygon` | `polygon` |
| `Path` | `path` |
| `Line` | `line` |
| `Image` | `image` with an explicit `crop`; a rect `clipPath` becomes `cornerRadius` |
| `Group`, `Polyline`, skewed objects, other classes | `raw` |

Every case that becomes `raw` is listed in [Known limitations](/guide/limitations#what-becomes-a-raw-element).

Options:

| Option | Default | Meaning |
|---|---|---|
| `artboard` | `"auto"` | `"auto"`, `"background"` or `{ name }`; see below |
| `width`, `height` | canvas JSON size, else the content's extent | Artboard size in background mode |
| `makeId` | `` (kind, n) => `${kind}_${n}` `` | Ids for objects that have none |

## Artboards

Editors put the page in one of two places, and both are supported:

- **Background mode.** The canvas itself is the page: element `(0, 0)` is canvas `(0, 0)`, and the artboard background is the canvas `background`. Canvas JSON doesn't store the canvas size, so pass `width` and `height` when importing.
- **Rect mode.** A locked `Rect` drawn first is the page, and it can sit anywhere on a larger canvas. Many editors name it `"clip"`. With `artboard: "auto"`, a first `Rect` named `clip` or `artboard` is detected; `{ name: "page" }` picks another name. Element coordinates are relative to the rect, and its position and extra properties are restored on export.

```ts
toFabricJSON(doc, { artboard: { mode: "rect", name: "clip", left: 120, top: 60 } });
```

## What survives a round trip

- Element ids, order and geometry, with checks against real fabric to within half a pixel.
- Properties the model doesn't cover (`styles`, `filters`, your own keys): kept in `fabricProps` and written back. Properties equal to fabric defaults are dropped to keep designs small.
- Other top-level canvas keys (such as `clipPath` or your own) and `version`, kept in `doc.meta`.
- `raw` objects, kept verbatim.

A path's box is the frame of its `d`. After an import, the box fits tightly around the shape and `d` is rewritten to match; the shape stays exactly where it was.
