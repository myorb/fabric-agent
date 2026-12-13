# Design checks

`lintDesign` finds layout problems a model can't see in its own coordinates. `design_edit` runs it on the changed elements after every edit, and `design_check` runs it on the whole design.

```ts
import { formatIssues, lintDesign } from "@myorb/fabric-agent";

const issues = lintDesign(doc);
// [{ severity: "warning", code: "low-contrast", ids: ["subtitle"], message: "..." }]

console.log(formatIssues(issues));
// - WARNING low-contrast: Text "subtitle" has contrast 2.36:1 against its backdrop (needs 4.5:1 for body text). Use a lighter or darker color.
```

Every message names the elements and says what to change.

## What is checked

| Code | Severity | When |
|---|---|---|
| `duplicate-id` | error | Two elements share an id |
| `off-artboard` | error | An element is entirely outside the artboard |
| `text-clipped` | warning | Text extends past an artboard edge |
| `bleeds` | info | A shape extends past an edge (not reported for shapes covering at least half the artboard, such as backgrounds) |
| `invisible` | info | Opacity is 0 |
| `empty-text` | warning | Text is empty or whitespace |
| `small-text` | warning | Font size below the minimum (2% of the artboard's shorter side, at least 12 px) |
| `word-too-wide` | warning | A single word is wider than its text box and will overflow |
| `low-contrast` | warning | Contrast below 4.5:1, or 3:1 for large text (24 px+, or 18.66 px+ bold) |
| `text-over-image` | info | Text on an image without a shadow, outline or text background; contrast can't be measured |
| `text-overlap` | warning | Two text elements overlap by more than 15% of the smaller one |

Hidden elements are skipped.

## Contrast against what's actually behind

`low-contrast` doesn't compare against the artboard background alone. At the text's center it stacks the filled shapes below it, blending translucent ones over the background, and compares with the result. White text on a dark card on a white page passes; white text that slides off the card fails. Gradients count as the average of their stops. The text's own opacity is taken into account.

## Options

```ts
lintDesign(doc, {
  minFontSize: 16,             // override the small-text threshold
  ids: ["title", "subtitle"],  // only issues that involve these elements
  ignore: ["bleeds"],          // skip checks by code
});
```

In tools: `createDesignTools({ lint: { ignore: ["bleeds"] } })`.

## Limits

Text width and height are **estimated** from character classes, not measured with the real font. Overflow and overlap results are close, but treat them as hints. On a live canvas, text heights come from fabric itself, which makes overlap and clipping checks exact vertically.
