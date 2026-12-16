# fabric-agent

**An AI-native SDK for [fabric.js](https://fabricjs.com).** Lets LLM agents read and edit fabric canvases reliably, without writing fabric JSON.

📖 **Documentation: [myorb.github.io/fabric-agent](https://myorb.github.io/fabric-agent/)**

Models do a poor job on raw fabric JSON. A Textbox has 60+ keys, positions depend on `originX`/`originY`, scale and stroke width, paths carry hidden offsets, and nothing has a stable name the model can refer to. fabric-agent puts a small model between the two:

| | fabric JSON | fabric-agent |
|---|---|---|
| Identity | array index | stable ids (`headline`, `cta-button`) |
| Position | `left/top` + origin + scale + stroke + angle | `x, y, width, height`, rotated about the center |
| Colors | `Gradient` with coords in px or % | `"#fff"` or `{ type: "linear", angle: 180, stops }` |
| Context size | ~9 KB for a 10-object poster | ~1.5 KB outline |
| Editing | rewrite the JSON | 9 validated, atomic operations |
| Feedback | none | layout and contrast checks after every edit |

```
npm install @myorb/fabric-agent zod        # fabric is an optional peer dependency
```

## Quick start: give an agent tools

```ts
import { createDesign, createDesignTools } from "@myorb/fabric-agent";

const tools = createDesignTools({
  doc: createDesign(1080, 1080, "#0f172a"),
  onChange: (doc) => save(doc),
});

// Anthropic
client.messages.create({ system: tools.systemPrompt, tools: tools.anthropic(), ... });
// tool_use block → tools.anthropicResult(block.id, await tools.execute(block.name, block.input))

// OpenAI: tools.openai() / tools.openaiResponses()
// MCP:    tools.mcp() for tools/list, tools.mcpResult(await tools.execute(...)) for tools/call
```

The tools:

| Tool | What it does |
|---|---|
| `design_read` | One line per element (or JSON): id, box, text, font, colors |
| `design_write` | Replace the whole design. Used to create one from scratch |
| `design_edit` | A batch of operations. All or nothing; returns what changed and the issues it caused |
| `design_check` | Off-artboard and clipped elements, overlapping text, small text, low contrast, words too wide for their box |
| `design_render` | A PNG the model can look at (enabled when you pass `render`) |

What the model reads back:

```
Artboard 1080x1080, background #0f172a. Coordinates are px from the artboard's top-left.
3 elements, listed back to front (later ones draw on top):
1. [title] text "Summer Sale" at (80, 120) size 920x~108, 1 line; Inter 96px, weight 800, color #ffffff, align left
2. [cta] rect at (80, 880) size 360x96, fill #f97316, radius 48
3. [cta-label] text "Shop now" at (80, 906) size 360x~41, 1 line; Inter 36px, color #111827, align center
```

Errors are written for the model to act on:

```
Nothing was applied. Operation #1 (update) failed: Unknown property "glitter" for text.
Allowed: id, name, rotation, opacity, shadow, locked, hidden, x, y, width, height, text, fontFamily, ...
```

Common borrowed names (`fill` on text, `textAlign`, `angle`, `left`, `rx` and others) are mapped to the right property, and the result includes a note saying so.

## Edit a live canvas

```ts
import { bindCanvas } from "@myorb/fabric-agent/canvas";

const binding = bindCanvas(canvas, { width: 1080, height: 1080 });

await binding.apply([
  { op: "update", id: "title", set: { text: "Launch day", color: "#2563eb" } },
  { op: "align", ids: ["title", "subtitle"], edge: "center" },
]);

const tools = binding.tools({ render: renderForTools() }); // agent tools that edit what the user sees
```

Changes sync per object, by id: objects that didn't change stay on the canvas as the same instances, so the user's selection of them is kept. Each tool call starts from the canvas's current state, so edits the user makes between calls are kept.

## Convert

```ts
import { fromFabricJSON, toFabricJSON } from "@myorb/fabric-agent";

const doc = fromFabricJSON(canvas.toJSON(), { width: 1080, height: 1080 });
await canvas.loadFromJSON(toFabricJSON(doc));
```

- **Pure.** The core package doesn't import fabric, so it runs on servers, edge runtimes and workers.
- **Placement is exact.** Tests check every element kind against real fabric 7 objects.
- **Unknown objects are kept.** Groups, skewed objects and unknown classes become `raw` elements that keep the original fabric object. They can still be moved, faded, hidden or removed. See [known limitations](https://myorb.github.io/fabric-agent/guide/limitations).
- **Artboard rects.** Editors that draw the page as a locked rect (`name: "clip"`) are detected, and the offset is restored when you convert back.
- **Unmodelled properties are kept.** fabric properties the SDK doesn't model (text styles, filters, custom keys) are carried through a round trip.
- **Output doesn't depend on fabric's origin defaults.** Every object is written with `originX: "left"`, `originY: "top"`.

## Element kinds

`text` · `rect` · `ellipse` · `triangle` · `star` · `polygon` · `path` (SVG `d`, optional `viewBox`) · `line` (`x1,y1 → x2,y2`) · `image` (`cover` / `contain` / `fill`, crop, corner radius) · `raw`

Every element has an `id`, optional `name`, `rotation` (degrees about its center), `opacity`, `shadow`, `locked`, `hidden`. Full schema: [`src/schema.ts`](src/schema.ts). It is also exported as Zod (`DesignDocSchema`) for structured outputs.

## Operations

`add` · `update` · `remove` · `move` · `reorder` · `align` · `distribute` · `duplicate` · `set_artboard`

```ts
import { applyOps } from "@myorb/fabric-agent";

const result = applyOps(doc, [
  { op: "add", element: { id: "badge", kind: "star", x: 860, y: 60, width: 160, height: 160, fill: "#facc15" } },
  { op: "distribute", ids: ["a", "b", "c"], axis: "horizontal" },
]);
if (!result.ok) console.log(result.errors); // [{ index, op, message }]; nothing applied
```

## Render on a server

```ts
import * as fabric from "fabric/node";
import { renderToDataURL } from "@myorb/fabric-agent/canvas";

const png = await renderToDataURL(doc, { fabric, multiplier: 2 });
```

## Example agents

Each one designs a poster, checks it, renders it, fixes what it sees, and writes `poster.json` + `poster.png`:

- [`examples/anthropic-agent.ts`](examples/anthropic-agent.ts): Claude, on the Anthropic Messages API
- [`examples/openai-agent.ts`](examples/openai-agent.ts): the OpenAI Responses API (set `OPENAI_MODEL` to pick the model)
- [`examples/mcp-server.ts`](examples/mcp-server.ts): an MCP server (stdio) that lets Claude Desktop or Cursor edit a fabric JSON file

## For AI assistants

[`llms.txt`](llms.txt) is a compact reference for coding assistants that integrate this library.

## Development

```
bun install
bun run test       # vitest, including placement checks against real fabric (fabric/node)
bun run typecheck
bun run build
```

## License

MIT
