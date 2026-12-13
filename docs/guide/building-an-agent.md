# Building an agent

A complete design agent on the Anthropic Messages API: the model creates a design, reads the issues after each edit, renders it to look at the result, and fixes what it sees. The same code is in [`examples/anthropic-agent.ts`](https://github.com/myorb/fabric-agent/blob/main/examples/anthropic-agent.ts); an OpenAI Responses API version is in [`examples/openai-agent.ts`](https://github.com/myorb/fabric-agent/blob/main/examples/openai-agent.ts).

## Setup

```sh
npm install @myorb/fabric-agent zod fabric @anthropic-ai/sdk
ant auth login   # or set ANTHROPIC_API_KEY
```

On a server, rendering uses `fabric/node`, which needs the `canvas` and `jsdom` packages (installed with fabric as optional dependencies).

## The loop

```ts
import Anthropic from "@anthropic-ai/sdk";
import * as fabric from "fabric/node";
import { createDesign, createDesignTools, toFabricJSON } from "@myorb/fabric-agent";
import { renderForTools } from "@myorb/fabric-agent/canvas";

const tools = createDesignTools({
  doc: createDesign(1080, 1350),
  render: renderForTools({ fabric }), // lets the model look at its work
});

const client = new Anthropic();
const messages: Anthropic.Beta.BetaMessageParam[] = [
  { role: "user", content: "Design this on the 1080x1350 artboard, then render and polish it: a poster for a jazz night on Friday at 9pm" },
];

for (let turn = 0; turn < 20; turn++) {
  const response = await client.beta.messages
    .stream({
      model: "claude-opus-5-5",
      max_tokens: 64000,
      output_config: { effort: "high" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default", // if the request is declined, retry it on a fallback model
      system: tools.systemPrompt,
      tools: tools.anthropic(),
      messages,
    })
    .finalMessage();

  // Keep the whole content, thinking blocks included.
  messages.push({ role: "assistant", content: response.content });

  if (response.stop_reason === "refusal") break;
  if (response.stop_reason !== "tool_use") break; // the model is done

  // Run every tool call, then send all results back in one user message.
  const results = [];
  for (const block of response.content) {
    if (block.type !== "tool_use") continue;
    results.push(tools.anthropicResult(block.id, await tools.execute(block.name, block.input)));
  }
  messages.push({ role: "user", content: results });
}

await saveDesign(toFabricJSON(tools.doc)); // load it with canvas.loadFromJSON()
```

## What a run looks like

1. `design_write` with an artboard and 8–12 elements. The result lists every element and the issues, such as a headline wider than the artboard.
2. `design_edit` with a batch of fixes: narrower headline, `align` to center, lighter subtitle color.
3. `design_render`. The model sees a PNG and notices something the checks can't, such as a weak focal point or uneven spacing.
4. Another `design_edit`, then a final answer describing the poster.

## Tips

- **Batch.** The system prompt asks for few, large edits; each `design_edit` is all or nothing, so a batch either works or comes back with one clear error.
- **Render near the end.** Images cost more tokens than text. One or two renders after the layout settles are enough.
- **Seed with a brand.** Put fonts, colors and logo URLs in the user message; the model will use them in `design_write`.
- **Edit existing work.** Start from `fromFabricJSON(savedJson)` instead of `createDesign` to let the model change a design a person made. See [Existing editors](/guide/existing-editors).
- **Bound the loop.** Cap turns as above. Each turn's tool output is short (an outline and issues), so context grows slowly.
