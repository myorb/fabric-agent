/**
 * A design agent on the Anthropic Messages API: Claude creates a poster, checks it, renders it,
 * and fixes what it sees. Writes poster.json (fabric canvas JSON) and poster.png.
 *
 *   ant auth login   # or set ANTHROPIC_API_KEY
 *   bun examples/anthropic-agent.ts "A poster for a jazz night on Friday at 9pm"
 */
import { writeFileSync } from "node:fs";

import Anthropic from "@anthropic-ai/sdk";
import * as fabric from "fabric/node";

import { createDesign, createDesignTools, toFabricJSON } from "../src/index.js";
import { renderForTools, renderToDataURL } from "../src/canvas.js";

const brief = process.argv[2] ?? "An Instagram post announcing a summer sale, 30% off everything";

const tools = createDesignTools({
  doc: createDesign(1080, 1350),
  render: renderForTools({ fabric }),
});

const client = new Anthropic();
const messages: Anthropic.Beta.BetaMessageParam[] = [
  { role: "user", content: `Design this on the 1080x1350 artboard, then render and polish it: ${brief}` },
];

for (let turn = 0; turn < 20; turn++) {
  const response = await client.beta.messages
    .stream({
      model: "claude-opus-5-5",
      max_tokens: 64000,
      output_config: { effort: "high" },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: tools.systemPrompt,
      tools: tools.anthropic() as Anthropic.Beta.BetaTool[],
      messages,
    })
    .finalMessage();

  // Keep the whole content (thinking blocks included) so the conversation stays valid.
  messages.push({ role: "assistant", content: response.content });

  if (response.stop_reason === "refusal") {
    console.error("Declined:", response.stop_details?.explanation);
    break;
  }
  if (response.stop_reason !== "tool_use") {
    for (const block of response.content) if (block.type === "text") console.log(block.text);
    break;
  }

  // Run every tool call, then return all results in one user message.
  const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
  for (const block of response.content) {
    if (block.type !== "tool_use") continue;
    console.log(`→ ${block.name}`);
    const out = await tools.execute(block.name, block.input);
    results.push(tools.anthropicResult(block.id, out) as Anthropic.Beta.BetaToolResultBlockParam);
  }
  messages.push({ role: "user", content: results });
}

writeFileSync("poster.json", JSON.stringify(toFabricJSON(tools.doc), null, 2));
const png = await renderToDataURL(tools.doc, { fabric });
writeFileSync("poster.png", Buffer.from(png.split(",")[1]!, "base64"));
console.log("Wrote poster.json and poster.png");
