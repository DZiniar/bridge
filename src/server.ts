import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  createToolContext,
  createToolRegistry,
  type ToolContext,
  type ToolDefinition,
} from "./tools.js";
import { DESCRIPTION, NAME, VERSION } from "./version.js";

function registerTool(server: McpServer, tool: ToolDefinition): void {
  server.registerTool(
    tool.name,
    {
      title: tool.title,
      description: tool.description,
      inputSchema: tool.inputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (input: unknown) => {
      const result = await tool.handler(input);
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
        structuredContent: result,
      };
    },
  );
}

export interface BridgeServer {
  server: McpServer;
  tools: ToolDefinition[];
}

export function createBridgeServer(context?: ToolContext): BridgeServer {
  const resolved = context ?? createToolContext();
  const tools = createToolRegistry(resolved);
  const server = new McpServer(
    { name: NAME, version: VERSION },
    { instructions: DESCRIPTION },
  );

  for (const tool of tools) registerTool(server, tool);

  return { server, tools };
}

/**
 * Connect a Bridge server to the process's stdio. Returns once the transport
 * is connected; the process stays alive while the client keeps stdin open.
 */
export async function serveStdio(context?: ToolContext): Promise<BridgeServer> {
  const resolved = context ?? createToolContext();
  const instance = createBridgeServer(resolved);
  const transport = new StdioServerTransport();

  let closing = false;
  const shutdown = async (): Promise<void> => {
    if (closing) return;
    closing = true;
    try {
      await instance.server.close();
    } finally {
      resolved.databases.closeAll();
    }
  };

  process.once("SIGINT", () => {
    void shutdown().then(() => process.exit(0));
  });
  process.once("SIGTERM", () => {
    void shutdown().then(() => process.exit(0));
  });

  await instance.server.connect(transport);
  return instance;
}

export { createToolContext, createToolRegistry };
export type { ToolContext, ToolDefinition };
