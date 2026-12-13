# Issue codes

Issues returned by `lintDesign`, `design_check` and `design_edit`. How the checks work: [Design checks](/guide/checks).

```ts
type Issue = {
  severity: "error" | "warning" | "info";
  code: string;
  ids: string[];   // the elements involved
  message: string; // says what is wrong and what to change
};
```

| Code | Severity | Elements | Meaning | Typical fix |
|---|---|---|---|---|
| `duplicate-id` | error | the id | Several elements share one id | Give each element its own id |
| `off-artboard` | error | 1 | Entirely outside the artboard; it won't be seen | Move it in, or remove it |
| `text-clipped` | warning | 1 text | Extends past an artboard edge | Move it in, narrow it, or reduce `fontSize` |
| `bleeds` | info | 1 shape | Extends past an edge; skipped for shapes covering at least half the artboard | Usually fine; move it in if not intended |
| `invisible` | info | 1 | `opacity` is 0 | Raise opacity, or use `hidden` |
| `empty-text` | warning | 1 text | No visible text | Add text, or remove it |
| `small-text` | warning | 1 text | Below `minFontSize` (default: 2% of the shorter side, at least 12 px) | Increase `fontSize` |
| `word-too-wide` | warning | 1 text | A single word is wider than the box | Widen the box or reduce `fontSize` |
| `low-contrast` | warning | 1 text | Under 4.5:1, or 3:1 for large text (24 px+, or 18.66 px+ bold) | Change `color`, or what's behind the text |
| `text-over-image` | info | 1 text | On an image with no shadow, outline or highlight | Add `shadow`, `stroke`, `textBackground` or an overlay |
| `text-overlap` | warning | 2 texts | Overlap above 15% of the smaller box | Move one, or reduce sizes |

Skip codes with `lintDesign(doc, { ignore: ["bleeds"] })`, or `createDesignTools({ lint: { ignore: [...] } })`.
