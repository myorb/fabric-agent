/**
 * The same design agent on the OpenAI Responses API: the model creates a poster, checks it,
 * renders it, and fixes what it sees. Writes poster.json (fabric canvas JSON) and poster.png.
 *
 *   export OPENAI_API_KEY=...        # OPENAI_MODEL picks the model (default gpt-5)
 *   bun examples/openai-agent.ts "A poster for a jazz night on Friday at 9pm"
 */
import { writeFileSync } from "node:fs";

import * as fabric from "fabric/node";
import OpenAI from "openai";
import type { ResponseFunctionCallOutputItemList, ResponseInputItem } from "openai/resources/responses/responses";

import { createDesign, createDesignTools, toFabricJSON } from "../src/index.js";
import { renderForTools, renderToDataURL } from "../src/canvas.js";

const brief = process.argv[2] ?? "An Instagram post announcing a summer sale, 30% off everything";
const model = process.env.OPENAI_MODEL ?? "gpt-5";

const tools = createDesignTools({
  doc: createDesign(1080, 1350),
  render: renderForTools({ fabric }),
});

const client = new OpenAI();
// Stateless: the whole conversation goes back each turn, model output items included.
const input: ResponseInputItem[] = [
  { role: "user", content: `Design this on the 1080x1350 artboard, then render and polish it: ${brief}` },
];

for (let turn = 0; turn < 20; turn++) {
  const response = await client.responses.create({
    model,
    instructions: tools.systemPrompt,
    tools: tools.openaiResponses(),
    input,
    store: false,
  });

  input.push(...(response.output as ResponseInputItem[]));

  const calls = response.output.filter((item) => item.type === "function_call");
  if (calls.length === 0) {
    console.log(response.output_text);
    break;
  }

  // Run every function call and answer each by call_id. Renders come back as an image.
  for (const call of calls) {
    console.log(`→ ${call.name}`);
    let args: unknown;
    try {
      args = JSON.parse(call.arguments || "{}");
    } catch {
      input.push({ type: "function_call_output", call_id: call.call_id, output: "Arguments were not valid JSON. Send them again." });
      continue;
    }
    const out = await tools.execute(call.name, args);
    const text = out.isError ? `Error: ${out.text}` : out.text;
    const output: string | ResponseFunctionCallOutputItemList = out.image
      ? [
          { type: "input_text", text },
          { type: "input_image", image_url: `data:${out.image.mimeType};base64,${out.image.data}`, detail: "high" },
        ]
      : text;
    input.push({ type: "function_call_output", call_id: call.call_id, output });
  }
}

writeFileSync("poster.json", JSON.stringify(toFabricJSON(tools.doc), null, 2));
const png = await renderToDataURL(tools.doc, { fabric });
writeFileSync("poster.png", Buffer.from(png.split(",")[1]!, "base64"));
console.log("Wrote poster.json and poster.png");
