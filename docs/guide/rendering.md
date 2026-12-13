# Rendering

Models fix design problems best when they can see the result. `@myorb/fabric-agent/canvas` renders a design to an image with fabric, in the browser or on a server.

```ts
import { renderToDataURL } from "@myorb/fabric-agent/canvas";

const url = await renderToDataURL(doc, { format: "png", multiplier: 2 });
```

| Option | Default | Meaning |
|---|---|---|
| `format` | `"png"` | `"png"` or `"jpeg"` |
| `multiplier` | `1` | Output scale; `2` for a sharper image |
| `quality` | `0.92` | JPEG quality |
| `fabric` | the `fabric` module | The fabric module to render with; on a server, `fabric/node` |

The output is exactly the artboard: in rect mode the offset is ignored and the artboard rect becomes the background.

## On a server

fabric's Node entry uses `jsdom` and node-canvas (`canvas`), installed with fabric as optional dependencies.

```ts
import * as fabric from "fabric/node";
import { renderToDataURL } from "@myorb/fabric-agent/canvas";

const url = await renderToDataURL(doc, { fabric });
const png = Buffer.from(url.split(",")[1]!, "base64");
```

Fonts: node-canvas only draws fonts it knows. Register the design's fonts with `registerFont` from the `canvas` package before rendering, or text will use a fallback font.

## Letting the model see

`renderForTools` adapts the renderer to the tools' `render` option, which adds the `design_render` tool:

```ts
import { createDesignTools } from "@myorb/fabric-agent";
import { renderForTools } from "@myorb/fabric-agent/canvas";

const tools = createDesignTools({ doc, render: renderForTools({ fabric }) });
```

The tool result includes the image; `tools.anthropicResult()` and `tools.mcpResult()` turn it into an image block.

## Your own renderer

`render` takes any `(doc) => Promise<{ mimeType, data }>` where `data` is base64. Use it to render in a headless browser with your editor's own fonts and effects:

```ts
createDesignTools({
  doc,
  render: async (doc) => ({ mimeType: "image/png", data: await myRenderer(toFabricJSON(doc)) }),
});
```
