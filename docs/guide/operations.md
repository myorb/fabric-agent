# Edit operations

Operations are the verbs a model (or your code) uses to change a design.

```ts
import { applyOps } from "@myorb/fabric-agent";

const result = applyOps(doc, [
  { op: "add", element: { id: "badge", kind: "star", x: 860, y: 60, width: 160, height: 160, fill: "#facc15" } },
  { op: "update", id: "title", set: { text: "Now 40% off", fontSize: 88 } },
  { op: "distribute", ids: ["a", "b", "c"], axis: "horizontal" },
]);

if (result.ok) {
  result.doc;        // the new design
  result.messages;   // one line per operation: 'Added star "badge" at (860, 60) 160x160.'
  result.notes;      // e.g. '"fill" was read as "color" for text elements.'
  result.changedIds; // elements added or modified that still exist
} else {
  result.errors;     // [{ index: 1, op: "update", message: "..." }]
  result.doc;        // the original, unchanged
}
```

## Rules

- **All or nothing.** If any operation fails, none are applied and the error names its index.
- **No mutation.** The input design is never changed.
- **In order.** Each operation sees the result of the ones before it, so you can add an element and align it in the same batch.
- **Validated.** Values go through the [element schema](/reference/elements); errors give the path, such as `width: Too small: expected number to be >0`.

## The operations

| Operation | Example |
|---|---|
| `add` | `{ op: "add", element: { kind: "rect", x: 0, y: 0, width: 100, height: 100 }, above?: "bg" }` |
| `update` | `{ op: "update", id: "title", set: { fontSize: 48, color: "#fff" } }` |
| `remove` | `{ op: "remove", ids: ["old-badge"] }` |
| `move` | `{ op: "move", ids: ["logo", "tagline"], dx: 0, dy: -40 }` |
| `reorder` | `{ op: "reorder", id: "photo", to: "back" }` or `{ ..., above: "bg" }` |
| `align` | `{ op: "align", ids: ["title"], edge: "center" }` |
| `distribute` | `{ op: "distribute", ids: ["a", "b", "c"], axis: "vertical", gap: 24 }` |
| `duplicate` | `{ op: "duplicate", id: "card", newId: "card-2", dx: 0, dy: 320 }` |
| `set_artboard` | `{ op: "set_artboard", width: 1080, height: 1920, scaleContent: true }` |

Every field: [Operations reference](/reference/operations).

## Updates

`set` holds the properties to change. Setting an optional property to `null` removes it (for example `{ shadow: null }`). `kind` and `id` can't change.

### Forgiving names, strict checking

Models often borrow names from CSS or from fabric. These are mapped and reported in `notes`:

| Element | Accepted | Means |
|---|---|---|
| any | `angle`, `left`, `top`, `strokeDashArray`, `visible` | `rotation`, `x`, `y`, `strokeDash`, `!hidden` |
| text | `fill`, `textAlign`, `charSpacing`, `textBackgroundColor`, `backgroundColor`, `content`, `font` | `color`, `align`, `letterSpacing`, `textBackground`, `textBackground`, `text`, `fontFamily` |
| rect | `rx`, `ry`, `borderRadius`, `color`, `backgroundColor` | `cornerRadius`, `cornerRadius`, `cornerRadius`, `fill`, `fill` |
| shapes | `color` | `fill` |
| star | `points` | `spikes` |
| path | `path`, `color` | `d`, `fill` |
| image | `url`, `objectFit`, `borderRadius` | `src`, `fit`, `cornerRadius` |
| line | `color`, `width` | `stroke`, `strokeWidth` |

Any other unknown property fails the batch with the list of allowed properties, rather than being dropped silently.

## Alignment and distribution use visible bounds

`align` and `distribute` work on what you see: the box after rotation (and the estimated height for text). Aligning a rotated card to `left` puts its leftmost corner on the edge.

- `align` with one id aligns to the artboard; with several, to their combined bounds. Override with `relativeTo`.
- `distribute` keeps the ids in the order given. Without `gap`, it spaces them evenly between the first and last; with `gap`, it stacks them from the first.

## One at a time

`applyOp(doc, op)` applies a single operation and throws on error, returning `{ doc, message, changed }`.
