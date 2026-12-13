# Agent tools

`createDesignTools` wraps a design in a small set of tools any tool-calling model can use. It keeps the design in memory; save it from `onChange`.

```ts
import { createDesign, createDesignTools } from "@myorb/fabric-agent";

const tools = createDesignTools({
  doc: createDesign(1080, 1080),
  onChange: async (doc, { tool, changedIds }) => {
    await db.designs.update(designId, doc);
  },
  // render: renderForTools({ fabric }),  // adds design_render, see Rendering
  // prefix: "poster_",                   // tool names become poster_read, poster_edit, ...
  // lint: { minFontSize: 16 },           // passed to the design checks
});
```

## The tools

| Tool | Input | What it does |
|---|---|---|
| `design_read` | `{ format?: "outline" \| "json", ids? }` | The current design. `outline` (the default) is one line per element; `json` is the full model without internals |
| `design_edit` | `{ operations: Operation[] }` | Applies [operations](/guide/operations) in order, all or nothing. Returns what changed, the changed elements' new state, and the [issues](/guide/checks) they have |
| `design_write` | `{ artboard, elements }` | Replaces the whole design. For creating a design from scratch |
| `design_check` | `{ ids? }` | Runs the [design checks](/guide/checks) |
| `design_render` | `{}` | Returns an image of the design. Only present when you pass `render` |

Full schemas: [Tools reference](/reference/tools).

## Running a tool call

```ts
const out = await tools.execute(name, input);
// { text: string, isError?: boolean, image?: { mimeType, data /* base64 */ } }
```

`execute` never throws for bad input. Invalid arguments, unknown ids and failed operations come back as `isError: true` with a message written for the model:

```
Nothing was applied. Operation #1 (update) failed: No element "subtitle". Existing ids: bg, title, cta.
Fix it and send the whole batch again.
```

A successful edit reports its effect and anything it made worse:

```
Updated "title" (color).
Now:
- [title] text "Summer Sale" at (80, 120) size 920x~108.48, 1 line; Inter 96px, weight 800, color #1e293b, align left
Issues:
- WARNING low-contrast: Text "title" has contrast 1.22:1 against its backdrop (needs 3:1 for large text). Use a lighter or darker color.
```

## Provider adapters

The same tools in each provider's format:

| Provider | Tool definitions | Tool results |
|---|---|---|
| Anthropic Messages API | `tools.anthropic()` | `tools.anthropicResult(toolUseId, out)` → a `tool_result` block (text + image) |
| OpenAI Chat Completions | `tools.openai()` | `{ role: "tool", tool_call_id, content: out.text }` |
| OpenAI Responses | `tools.openaiResponses()` | `{ type: "function_call_output", call_id, output: out.text }` |
| MCP server | `tools.mcp()` for `tools/list` | `tools.mcpResult(out)` for `tools/call` |
| Anything else | `tools.tools`: `{ name, description, inputSchema }[]` | `out.text`, `out.image` |

Input schemas are JSON Schema made from the zod schemas (`toolJSONSchema`), describing the input side: fields with defaults are optional. Internal fields (`fabricProps`, `meta`) and the `raw` kind are left out, so a model can't write them.

## The system prompt

`tools.systemPrompt` (also exported as `DESIGN_AGENT_PROMPT`) explains the coordinate system, the element kinds and a working order: read, edit in batches, fix issues, render. Use it as the system prompt or append it to yours.

## Keeping the design in sync

- `tools.doc` is the current design.
- `tools.setDoc(doc)` replaces it, for example after the user edited the design in your app.
- With a live canvas, use [`bindCanvas(canvas).tools()`](/guide/live-canvas#agent-tools-on-a-live-canvas), which reads the canvas before every call.

## Exposing the tools over MCP

```ts
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: tools.mcp() }));
server.setRequestHandler(CallToolRequestSchema, async (req) =>
  tools.mcpResult(await tools.execute(req.params.name, req.params.arguments)),
);
```

For a server that hosts many designs, create one tool set per request from the stored design and save it in `onChange`.
