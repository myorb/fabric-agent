# Getting started

## Install

::: code-group

```sh [npm]
npm install @myorb/fabric-agent zod
```

```sh [bun]
bun add @myorb/fabric-agent zod
```

```sh [pnpm]
pnpm add @myorb/fabric-agent zod
```

:::

Install `fabric` too (v6 or v7) if you want to [edit a live canvas](/guide/live-canvas) or [render images](/guide/rendering). The core package doesn't need it.

## Create a design

```ts
import { applyOps, createDesign, describeDesign } from "@myorb/fabric-agent";

const doc = createDesign(1080, 1080, "#0f172a");

const result = applyOps(doc, [
  {
    op: "add",
    element: { id: "title", kind: "text", x: 80, y: 120, width: 920, text: "Summer Sale", fontSize: 96, fontWeight: 800, color: "#ffffff" },
  },
  { op: "add", element: { id: "cta", kind: "rect", x: 80, y: 880, width: 360, height: 96, fill: "#f97316", cornerRadius: 48 } },
]);

if (result.ok) console.log(describeDesign(result.doc));
```

```
Artboard 1080x1080, background #0f172a. Coordinates are px from the artboard's top-left.
2 elements, listed back to front (later ones draw on top):
1. [title] text "Summer Sale" at (80, 120) size 920x~108.48, 1 line; Inter 96px, weight 800, color #ffffff, align left
2. [cta] rect at (80, 880) size 360x96, fill #f97316, radius 48
```

`applyOps` never changes its input. It returns a new design, or `{ ok: false, errors }` with nothing applied.

## Put it on a canvas

```ts
import { toFabricJSON } from "@myorb/fabric-agent";

await canvas.loadFromJSON(toFabricJSON(result.doc));
canvas.requestRenderAll();
```

## Give it to a model

```ts
import Anthropic from "@anthropic-ai/sdk";
import { createDesign, createDesignTools } from "@myorb/fabric-agent";

const tools = createDesignTools({
  doc: createDesign(1080, 1350),
  onChange: (doc) => saveSomewhere(doc),
});

const client = new Anthropic();
const response = await client.messages.create({
  model: "claude-opus-5-5",
  max_tokens: 16000,
  system: tools.systemPrompt,
  tools: tools.anthropic(),
  messages: [{ role: "user", content: "Design a poster for a jazz night on Friday at 9pm." }],
});

for (const block of response.content) {
  if (block.type === "tool_use") {
    const out = await tools.execute(block.name, block.input);
    // send tools.anthropicResult(block.id, out) back in the next user message
  }
}
```

That's one turn. [Building an agent](/guide/building-an-agent) shows the full loop, including rendering so the model can see its work.

## Next

- [The design model](/guide/design-model)
- [Agent tools](/guide/agent-tools)
- [Editing a live canvas](/guide/live-canvas)
