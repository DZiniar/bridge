import { z } from "zod";
import type { ZodRawShape } from "zod";
import { chartAltText, renderChartSvg } from "./charts.js";
import type { Config } from "./config.js";
import { loadConfig } from "./config.js";
import {
  DATABASE_NAMES,
  DatabaseRegistry,
  type DatabaseName,
} from "./database.js";
import { openDocsStore, type DocsStore } from "./docs.js";
import { MAX_QUERY_LENGTH } from "./sql-guard.js";

export type ToolResult = Record<string, unknown>;

export interface ToolDefinition {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: ZodRawShape;
  readonly handler: (input: unknown) => Promise<ToolResult>;
}

export interface ToolContext {
  readonly config: Config;
  readonly documents: DocsStore;
  readonly databases: DatabaseRegistry;
}

interface ToolConfig<S extends ZodRawShape> {
  name: string;
  title: string;
  description: string;
  inputSchema: S;
  handler: (
    input: z.infer<z.ZodObject<S>>,
  ) => ToolResult | Promise<ToolResult>;
}

function defineTool<S extends ZodRawShape>(config: ToolConfig<S>): ToolDefinition {
  const schema = z.object(config.inputSchema);
  return {
    name: config.name,
    title: config.title,
    description: config.description,
    inputSchema: config.inputSchema,
    handler: async (input) => {
      const parsed = schema.parse(input) as z.infer<z.ZodObject<S>>;
      return config.handler(parsed);
    },
  };
}

const databaseName = z.enum(DATABASE_NAMES);

export function createToolContext(config: Config = loadConfig()): ToolContext {
  return {
    config,
    documents: openDocsStore(config.contentDir),
    databases: new DatabaseRegistry(config),
  };
}

export function createToolRegistry(context: ToolContext): ToolDefinition[] {
  return [
    defineTool({
      name: "list_documents",
      title: "List documents",
      description:
        "List the available Markdown documents with their slugs, titles and short descriptions. Call this before searching or reading.",
      inputSchema: {},
      handler: () => {
        const documents = context.documents.list();
        return { count: documents.length, documents };
      },
    }),

    defineTool({
      name: "search_documents",
      title: "Search documents",
      description:
        "Search the Markdown documents and return ranked excerpts with the matching slug and title. Use read_document to load a full page.",
      inputSchema: {
        query: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .describe("Words to look for, for example 'read-only query guard'."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .default(5)
          .describe("Maximum number of excerpts to return (1-20)."),
      },
      handler: ({ query, limit }) => {
        const results = context.documents.search(query, limit);
        return { query, count: results.length, results };
      },
    }),

    defineTool({
      name: "read_document",
      title: "Read document",
      description:
        "Return the full Markdown body of one document by slug, plus its title and description.",
      inputSchema: {
        slug: z
          .string()
          .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
          .describe("Document slug from list_documents or search_documents."),
      },
      handler: ({ slug }) => {
        const document = context.documents.read(slug);
        if (!document) {
          throw new Error(
            `Document "${slug}" was not found. Call list_documents to see valid slugs.`,
          );
        }
        return {
          slug: document.slug,
          title: document.title,
          description: document.description,
          markdown: document.body,
        };
      },
    }),

    defineTool({
      name: "list_databases",
      title: "List databases",
      description:
        "List the three read-only demo databases and the tables inside each one.",
      inputSchema: {},
      handler: () => {
        const databases = context.databases.list();
        return { count: databases.length, databases };
      },
    }),

    defineTool({
      name: "describe_schema",
      title: "Describe schema",
      description:
        "Describe one table: columns, types, nullability, primary keys, foreign keys and indexes. Call this before writing SQL.",
      inputSchema: {
        database: databaseName.describe("Demo database name."),
        table: z
          .string()
          .trim()
          .min(1)
          .describe("Table name from list_databases."),
      },
      handler: ({ database, table }) =>
        context.databases.describe(database, table) as unknown as ToolResult,
    }),

    defineTool({
      name: "run_readonly_query",
      title: "Run read-only query",
      description:
        "Run exactly one SELECT or WITH statement against one demo database. Comments, stacked statements, writes and administrative keywords are rejected. Results are capped at the configured row limit.",
      inputSchema: {
        database: databaseName.describe("Demo database name."),
        sql: z
          .string()
          .trim()
          .min(1)
          .max(MAX_QUERY_LENGTH)
          .describe(
            "One SELECT or WITH statement. No semicolon-separated statements and no comments.",
          ),
      },
      handler: ({ database, sql }) =>
        context.databases.query(database, sql) as unknown as ToolResult,
    }),

    defineTool({
      name: "render_chart",
      title: "Render chart",
      description:
        "Render a bar or line chart as accessible inline SVG. Use it when the client cannot draw charts itself. Points are label/value pairs and values may be negative.",
      inputSchema: {
        title: z.string().trim().min(1).max(120).describe("Chart title."),
        unit: z
          .string()
          .trim()
          .min(1)
          .max(40)
          .describe("Unit shown under the title, for example 'USD' or 'tickets'."),
        kind: z
          .enum(["bar", "line"])
          .default("bar")
          .describe("Chart kind. Use line only for an ordered series."),
        description: z
          .string()
          .trim()
          .max(500)
          .optional()
          .describe("Optional accessible description; generated when omitted."),
        points: z
          .array(
            z.object({
              label: z.string().trim().min(1).max(80),
              value: z.number().finite(),
            }),
          )
          .min(1)
          .max(24)
          .describe("One to twenty-four label/value points."),
      },
      handler: (spec) => {
        const kind = spec.kind ?? "bar";
        return {
          title: spec.title,
          unit: spec.unit,
          kind,
          alt: chartAltText({ ...spec, kind }),
          svg: renderChartSvg({ ...spec, kind }),
        };
      },
    }),
  ];
}

export function createDefaultRegistry(
  config: Config = loadConfig(),
): { context: ToolContext; tools: ToolDefinition[] } {
  const context = createToolContext(config);
  return { context, tools: createToolRegistry(context) };
}

export function findTool(
  tools: readonly ToolDefinition[],
  name: string,
): ToolDefinition {
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) {
    throw new Error(
      `Unknown tool "${name}". Available tools: ${tools
        .map((candidate) => candidate.name)
        .join(", ")}.`,
    );
  }
  return tool;
}

export { DATABASE_NAMES, type DatabaseName };
