# API

Everything the package exports. Types come with the package (`dist/*.d.ts`).

## `@myorb/fabric-agent`

The core. Pure TypeScript, no fabric import.

### Designs

| Export | Signature | |
|---|---|---|
| `createDesign` | `(width, height, background = "#ffffff") => DesignDoc` | An empty design |
| `parseDesign` | `(input: unknown) => DesignDoc` | Validates and fills defaults; throws `ZodError` |
| `DesignDocSchema` | zod schema | The whole design |
| `ElementSchema` | zod schema | A stored element (`id` required) |
| `NewElementSchema` | zod schema | An element to add (`id` optional) |
| `ElementSchemas` | `{ text, rect, ellipse, ... }` | One zod schema per kind |
| `ArtboardSchema`, `PaintSchema`, `ColorSchema`, `ShadowSchema`, `LinearGradientSchema`, `RadialGradientSchema`, `GradientStopSchema` | zod schemas | Parts |

Types: `DesignDoc`, `DesignDocInput`, `Element`, `ElementInput`, `ElementKind`, `ElementOf<K>`, `Artboard`, `Paint`, `Color`, `Shadow`, `LinearGradient`, `RadialGradient`, `GradientStop`.

### Conversion

| Export | Signature | |
|---|---|---|
| `toFabricJSON` | `(doc, options?: ToFabricOptions) => FabricJSON` | Canvas JSON for `loadFromJSON` |
| `fromFabricJSON` | `(json, options?: FromFabricOptions) => DesignDoc` | From canvas JSON, a JSON string, or an object array |
| `elementToFabric` | `(element) => Serialized` | One fabric object |
| `elementFromFabric` | `(object, id) => Element` | One element; never throws (unknown → `raw`) |
| `paintToFabric` | `(paint, width, height) => unknown` | Color string or serialized gradient |
| `paintFromFabric` | `(fill, width, height) => Paint \| undefined` | |
| `imageGeometry` | `(image, natural?) => { width, height, cropX, cropY, scaleX, scaleY, inner }` | Image fit math |
| `serializedBox` | `(object) => Box` | Unrotated box of any serialized fabric object |

Types: `ToFabricOptions`, `FromFabricOptions`, `ArtboardMode`, `FabricJSON`, `Serialized`. See [Converting](/guide/converting).

### Operations

| Export | Signature | |
|---|---|---|
| `applyOps` | `(doc, ops) => ApplyResult` | All or nothing; never mutates |
| `applyOp` | `(doc, op, notes?) => { doc, message, changed }` | One operation; throws on error |
| `OperationSchema` | zod schema | A single operation |
| `nextId` | `(doc, kind) => string` | The id `add` would generate |
| `translateElement` | `(element, dx, dy) => Element` | |
| `formatZodError` | `(error: ZodError) => string` | `path: message; ...` |

Types: `Operation`, `OperationInput`, `ApplyResult`, `OpError`. See [Operations](/reference/operations).

### Reading and checking

| Export | Signature | |
|---|---|---|
| `describeDesign` | `(doc, { ids? }?) => string` | The outline the model reads |
| `describeElement` | `(element) => string` | One outline line |
| `describePaint` | `(paint) => string` | |
| `designForModel` | `(doc, { ids? }?) => object` | JSON without internals |
| `lintDesign` | `(doc, options?: LintOptions) => Issue[]` | [Design checks](/guide/checks) |
| `formatIssues` | `(issues) => string` | |

Types: `Issue`, `LintOptions`, `Severity`, `DescribeOptions`.

### Tools

| Export | Signature | |
|---|---|---|
| `createDesignTools` | `(options: DesignToolsOptions) => DesignTools` | [Agent tools](/guide/agent-tools) |
| `DESIGN_AGENT_PROMPT` | `string` | The system prompt |
| `toolJSONSchema` | `(zodSchema, { dropRaw? }?) => JSONSchema` | Input-side JSON Schema without internals |

`DesignTools` has: `tools`, `names`, `execute(name, input)`, `systemPrompt`, `doc`, `setDoc(doc)`, `nextId(kind)`, `anthropic()`, `anthropicResult(id, out)`, `openai()`, `openaiResponses()`, `mcp()`, `mcpResult(out)`.

Types: `DesignToolsOptions`, `ToolSpec`, `ToolOutput`, `ToolImage`, `JSONSchema`.

### Geometry, color, paths

| Export | Signature | |
|---|---|---|
| `elementBox` | `(element) => Box` | Unrotated box (text height estimated if unknown) |
| `elementBounds` | `(element) => Box` | Box after rotation |
| `estimateTextWidth` | `(text, fontSize, letterSpacing?, bold?) => number` | |
| `estimateTextLines` | `(textElement) => string[]` | Predicted wrapping |
| `estimateTextHeight` | `(textElement) => number` | |
| `parseColor` | `(css) => { r, g, b, a } \| null` | hex, rgb(), hsl(), a few names |
| `contrastRatio` | `(a, b) => number` | WCAG 2, 1–21 |
| `parsePath` | `(d) => PathCommand[]` | Absolute M/L/C/Q/A/Z |
| `pathBounds` | `(commands) => Box` | Exact for lines and curves |
| `pathToString` | `(commands) => string` | |

Types: `Box`, `Point`, `PathCommand`.

## `@myorb/fabric-agent/canvas`

Needs `fabric` (v6 or v7).

| Export | Signature | |
|---|---|---|
| `bindCanvas` | `(canvas, options?: BindOptions) => CanvasBinding` | `read()`, `load(doc)`, `apply(ops)`, `tools(options?)`. See [Live canvas](/guide/live-canvas) |
| `registerIdProperty` | `(fabric?) => void` | Keep `id` and `name` in `toObject()` |
| `renderToDataURL` | `(doc, options?: RenderOptions) => Promise<string>` | See [Rendering](/guide/rendering) |
| `renderForTools` | `(options?: RenderOptions) => (doc) => Promise<ToolImage>` | For `createDesignTools({ render })` |

Types: `BindOptions`, `CanvasBinding`, `RenderOptions`.
