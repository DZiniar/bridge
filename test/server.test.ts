import { afterEach, describe, expect, it } from "vitest";
import { seedDemoData } from "../src/seed.js";
import { createBridgeServer } from "../src/server.js";
import { createToolContext } from "../src/tools.js";
import { testEnvironment, type TestEnvironment } from "./helpers.js";

let environment: TestEnvironment | undefined;

afterEach(() => {
  environment?.cleanup();
  environment = undefined;
});

describe("MCP server", () => {
  it("registers every tool on an importable McpServer", async () => {
    environment = testEnvironment();
    seedDemoData(environment.config);
    const context = createToolContext(environment.config);
    const { server, tools } = createBridgeServer(context);

    expect(server).toBeDefined();
    expect(tools.map((tool) => tool.name)).toContain("run_readonly_query");
    expect(tools).toHaveLength(7);

    await server.close();
    context.databases.closeAll();
  });
});
