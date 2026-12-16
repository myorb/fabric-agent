/**
 * An MCP server (stdio) that lets Claude Desktop or Cursor read and edit a fabric canvas JSON file.
 * Every edit is saved back to the file. If the file doesn't exist yet, it starts a blank design.
 *
 *   bun examples/mcp-server.ts <path-to-design.json> [width] [height]
 *
 * Add it to Claude Desktop (claude_desktop_config.json) or Cursor (.cursor/mcp.json):
 *
 *   {
 *     "mcpServers": {
 *       "fabric-agent": {
 *         "command": "bun",
 *         "args": ["/absolute/path/to/examples/mcp-server.ts", "/absolute/path/to/design.json"]
 *       }
 *     }
 *   }
 *
 * stdout carries the MCP protocol, so this file only ever logs to stderr.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import * as fabric from "fabric/node";

import { createDesign, createDesignTools, fromFabricJSON, toFabricJSON } from "../src/index.js";
import { renderForTools } from "../src/canvas.js";

const [fileArg, widthArg, heightArg] = process.argv.slice(2);
if (!fileArg) {
  console.error("Usage: bun examples/mcp-server.ts <path-to-design.json> [width] [height]");
  process.exit(1);
}

const file = resolve(fileArg);
const width = widthArg ? Number(widthArg) : undefined;
const height = heightArg ? Number(heightArg) : undefined;

const doc = existsSync(file)
  ? fromFabricJSON(JSON.parse(readFileSync(file, "utf8")), {
      ...(width !== undefined && { width }),
      ...(height !== undefined && { height }),
    })
  : createDesign(width ?? 1080, height ?? 1080);

const tools = createDesignTools({
  doc,
  render: renderForTools({ fabric }),
  onChange: (next) => {
    writeFileSync(file, JSON.stringify(toFabricJSON(next), null, 2) + "\n");
    console.error(`saved ${file}`);
  },
});

const server = new Server({ name: "fabric-agent", version: "0.1.0" }, { capabilities: { tools: {} } });

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: tools.mcp() }));
server.setRequestHandler(CallToolRequestSchema, async (req) =>
  tools.mcpResult(await tools.execute(req.params.name, req.params.arguments)),
);

await server.connect(new StdioServerTransport());
console.error(`fabric-agent MCP server ready, editing ${file}`);
