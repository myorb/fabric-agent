# Introduction

fabric-agent is a TypeScript library that sits between a language model and a [fabric.js](https://fabricjs.com) canvas. The model reads and edits a small, predictable **design model**. The library converts it to and from fabric exactly, checks the layout, and exposes the whole thing as tools any LLM API can call.

## The problem with raw fabric JSON

Asking a model to write or edit fabric's serialized JSON fails in predictable ways:

- **Positions are indirect.** Where an object appears depends on `left`/`top` together with `originX`/`originY`, `scaleX`/`scaleY`, `angle` and `strokeWidth`. fabric 6 changed the default origin from top-left to center, so the same JSON lands in different places depending on version and app config.
- **Shapes carry hidden offsets.** Polygons and paths are drawn around a `pathOffset` that fabric computes and never serializes.
- **Nothing has a name.** Objects are an array; "make the headline bigger" means finding index 3 and hoping it hasn't moved.
- **It's huge.** A Textbox serializes about 60 keys. A 10-object poster is around 9 KB of JSON, most of it defaults.
- **Errors are silent.** A misspelled key is ignored, and text pushed off the page looks fine in the JSON.

## What fabric-agent gives you

| | fabric JSON | fabric-agent |
|---|---|---|
| Identity | array index | stable ids: `headline`, `cta-button` |
| Position | `left/top` + origin + scale + stroke + angle | `x, y, width, height`, rotated about the center |
| Colors | `Gradient` objects with px or % coords | `"#fff"` or `{ type: "linear", angle: 180, stops }` |
| Context size | ~9 KB for a 10-object poster | ~1.5 KB outline |
| Editing | rewrite the JSON | nine validated, all-or-nothing [operations](/guide/operations) |
| Feedback | none | [layout and contrast checks](/guide/checks) after every edit |

## How the pieces fit

```
                ┌──────────── fabric-agent (no fabric import) ────────────┐
  LLM  ⇄ tools ─┤ design_read / design_edit / design_write / design_check  │
                │        ↓ operations           ↓ checks                  │
                │              DesignDoc (the design model)               │
                └────────── toFabricJSON ⇅ fromFabricJSON ────────────────┘
                                      ⇅
            fabric canvas (browser) · fabric/node (server) · saved JSON
```

- The core package (`@myorb/fabric-agent`) is pure TypeScript with one dependency, [zod](https://zod.dev). It runs on servers, edge runtimes, workers and browsers.
- `@myorb/fabric-agent/canvas` adds the parts that need fabric: [binding a live canvas](/guide/live-canvas) and [rendering](/guide/rendering). fabric is an optional peer dependency (v6 or v7).

## Where to go next

- [Getting started](/guide/getting-started): install it and give a model its first tools.
- [The design model](/guide/design-model): coordinates, element kinds, colors.
- [Building an agent](/guide/building-an-agent): a complete loop on the Anthropic API.
