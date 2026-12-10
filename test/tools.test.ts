import { afterEach, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { seedDemoData } from "../src/seed.js";
import { SqlGuardError } from "../src/sql-guard.js";
import {
  createToolContext,
  createToolRegistry,
  findTool,
  type ToolDefinition,
} from "../src/tools.js";
import { testEnvironment, type TestEnvironment } from "./helpers.js";

let environment: TestEnvironment | undefined;
let tools: ToolDefinition[] | undefined;
let context: ReturnType<typeof createToolContext> | undefined;

afterEach(() => {
  context?.databases.closeAll();
  context = undefined;
  tools = undefined;
  environment?.cleanup();
  environment = undefined;
});

function setup(): ToolDefinition[] {
  environment = testEnvironment();
  seedDemoData(environment.config);
  context = createToolContext(environment.config);
  tools = createToolRegistry(context);
  return tools;
}

async function call(name: string, input: unknown = {}): Promise<unknown> {
  return findTool(tools ?? [], name).handler(input);
}

describe("tool registry", () => {
  it("exposes the required tools in a stable order", () => {
    setup();
    expect((tools ?? []).map((tool) => tool.name)).toEqual([
      "list_documents",
      "search_documents",
      "read_document",
      "list_databases",
      "describe_schema",
      "run_readonly_query",
      "render_chart",
    ]);
    for (const tool of tools ?? []) {
      expect(tool.description.length).toBeGreaterThan(20);
      expect(tool.inputSchema).toBeTypeOf("object");
    }
  });

  it("finds a tool by name and rejects unknown names", () => {
    setup();
    expect(findTool(tools ?? [], "read_document").name).toBe("read_document");
    expect(() => findTool(tools ?? [], "drop_tables")).toThrow(/Unknown tool/);
  });
});

describe("document tools", () => {
  it("lists documents", async () => {
    setup();
    const result = (await call("list_documents")) as {
      count: number;
      documents: Array<{ slug: string; title: string; description: string }>;
    };
    expect(result.count).toBe(4);
    expect(result.documents[0]).toHaveProperty("slug");
    expect(result.documents[0]?.description.length).toBeGreaterThan(10);
  });

  it("searches with a default limit and a requested limit", async () => {
    setup();
    const result = (await call("search_documents", {
      query: "read-only query guard",
    })) as { count: number; results: Array<{ slug: string; excerpt: string }> };
    expect(result.count).toBeGreaterThan(0);
    expect(result.count).toBeLessThanOrEqual(5);
    expect(result.results[0]?.excerpt.length).toBeGreaterThan(20);

    const limited = (await call("search_documents", {
      query: "tickets",
      limit: 1,
    })) as { count: number };
    expect(limited.count).toBe(1);
  });

  it("reads a full document and rejects a missing slug", async () => {
    setup();
    const result = (await call("read_document", { slug: "analytics-handbook" })) as {
      markdown: string;
      title: string;
    };
    expect(result.title).toBe("Analytics handbook");
    expect(result.markdown).toContain("order_items");
    await expect(call("read_document", { slug: "missing" })).rejects.toThrow(
      /not found/,
    );
  });

  it("validates search input with Zod", async () => {
    setup();
    await expect(call("search_documents", { query: "" })).rejects.toBeInstanceOf(
      ZodError,
    );
    await expect(
      call("search_documents", { query: "x", limit: 0 }),
    ).rejects.toBeInstanceOf(ZodError);
  });
});

describe("database tools", () => {
  it("lists databases and describes a schema", async () => {
    setup();
    const list = (await call("list_databases")) as {
      count: number;
      databases: Array<{ name: string; tables: unknown[] }>;
    };
    expect(list.count).toBe(3);
    expect(list.databases.map((database) => database.name)).toEqual([
      "commerce",
      "support",
      "recruiting",
    ]);

    const schema = (await call("describe_schema", {
      database: "commerce",
      table: "orders",
    })) as { columns: Array<{ name: string }>; indexes: unknown[] };
    expect(schema.columns.map((column) => column.name)).toContain("total_cents");
    expect(schema.indexes.length).toBeGreaterThan(0);
  });

  it("runs one read-only query", async () => {
    setup();
    const result = (await call("run_readonly_query", {
      database: "support",
      sql: "SELECT status, COUNT(*) AS n FROM tickets GROUP BY status ORDER BY n DESC",
    })) as {
      columns: string[];
      rows: Array<Record<string, unknown>>;
      rowCount: number;
      truncated: boolean;
    };
    expect(result.columns).toEqual(["status", "n"]);
    expect(result.rowCount).toBeGreaterThan(0);
    expect(result.truncated).toBe(false);
  });

  it("rejects mutating queries and unknown tables", async () => {
    setup();
    await expect(
      call("run_readonly_query", {
        database: "commerce",
        sql: "UPDATE orders SET status = 'paid'",
      }),
    ).rejects.toBeInstanceOf(SqlGuardError);
    await expect(
      call("describe_schema", { database: "commerce", table: "nope" }),
    ).rejects.toThrow(/Unknown table/);
  });

  it("validates the database enum", async () => {
    setup();
    await expect(
      call("run_readonly_query", {
        database: "finance",
        sql: "SELECT 1",
      }),
    ).rejects.toBeInstanceOf(ZodError);
  });
});

describe("chart tool", () => {
  it("returns an SVG and alt text", async () => {
    setup();
    const result = (await call("render_chart", {
      title: "Tickets by status",
      unit: "tickets",
      points: [
        { label: "open", value: 12 },
        { label: "resolved", value: 27 },
      ],
    })) as { svg: string; alt: string; kind: string };
    expect(result.kind).toBe("bar");
    expect(result.svg).toContain('role="img"');
    expect(result.alt).toContain("Tickets by status");
  });

  it("supports line charts and rejects invalid points", async () => {
    setup();
    const line = (await call("render_chart", {
      title: "Trend",
      unit: "tickets",
      kind: "line",
      points: [
        { label: "jan", value: 2 },
        { label: "feb", value: 4 },
      ],
    })) as { svg: string };
    expect(line.svg).toContain("<path");
    await expect(
      call("render_chart", {
        title: "Empty",
        unit: "x",
        points: [],
      }),
    ).rejects.toBeInstanceOf(ZodError);
  });
});
