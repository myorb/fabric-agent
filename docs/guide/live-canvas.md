# Editing a live canvas

`@myorb/fabric-agent/canvas` connects a design to a fabric `Canvas` (or `StaticCanvas`) the user is looking at.

```ts
import { Canvas } from "fabric";
import { bindCanvas } from "@myorb/fabric-agent/canvas";

const canvas = new Canvas("editor", { width: 1080, height: 1080 });
const binding = bindCanvas(canvas, { width: 1080, height: 1080 });
```

| Method | What it does |
|---|---|
| `binding.read()` | The canvas as a `DesignDoc`, with measured text heights |
| `binding.load(doc)` | Makes the canvas show `doc` |
| `binding.apply(ops)` | Applies [operations](/guide/operations) to the canvas; returns the `applyOps` result. Nothing changes if any operation fails |
| `binding.tools(options?)` | [Agent tools](/guide/agent-tools) that read and write this canvas |

## Only changed objects are replaced

`load` and `apply` compare each element's fabric form before and after, by id. Unchanged objects stay on the canvas as the same instances, so the user's selection, event handlers you attached and any state on them survive. Changed elements are rebuilt with `util.enlivenObjects` and put in their place; the stacking order is then set to match the design. If a replaced object was selected, the selection is cleared.

```ts
await binding.apply([
  { op: "update", id: "title", set: { text: "Launch day", color: "#2563eb" } },
  { op: "align", ids: ["title", "subtitle"], edge: "center" },
]);
```

## Agent tools on a live canvas

```ts
const tools = binding.tools({ onChange: (doc) => autosave(doc) });
const out = await tools.execute("design_edit", input);
```

Each call reads the canvas first, so changes the user made between tool calls (dragging, retyping) are what the model sees and edits. Everything from [Agent tools](/guide/agent-tools) applies: `tools.anthropic()`, `tools.systemPrompt`, and so on.

## Options

`bindCanvas(canvas, options)` takes:

| Option | Default | Meaning |
|---|---|---|
| `width`, `height` | canvas size | Artboard size when the canvas background is the artboard |
| `artboard` | `"auto"` | How to find the artboard; see [Converting](/guide/converting#artboards) |
| `fabric` | the `fabric` module | Pass `await import("fabric/node")` or your own copy if your app uses a different fabric module instance |

## Ids on fabric objects

fabric's `toObject()` keeps only the properties it knows. `bindCanvas` registers `id` and `name` as custom properties so they survive. If you serialize the canvas yourself, call this once at startup:

```ts
import { registerIdProperty } from "@myorb/fabric-agent/canvas";

registerIdProperty(); // adds "id" and "name" to FabricObject.customProperties
```

## Images

When an image element has `fit: "cover"` or `"contain"` but no `naturalWidth`/`naturalHeight`, the pure converter can't compute the crop. It draws the image at 1:1 into the box, and `bindCanvas` corrects the scale and crop as soon as the image has loaded. Setting `naturalWidth` and `naturalHeight` avoids the correction.
