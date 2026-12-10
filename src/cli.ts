#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadConfig, type Config } from "./config.js";
import { seedDemoData } from "./seed.js";
import { serveStdio } from "./server.js";
import {
  createToolContext,
  createToolRegistry,
  findTool,
  type ToolContext,
} from "./tools.js";
import { NAME, VERSION } from "./version.js";

export interface CliIo {
  out: (message: string) => void;
  err: (message: string) => void;
  env: NodeJS.ProcessEnv;
  cwd: string;
}

const defaultIo: CliIo = {
  out: (message) => console.log(message),
  err: (message) => console.error(message),
  env: process.env,
  cwd: process.cwd(),
};

const HELP = `Bridge ${VERSION} — MCP server for documents and read-only demo data

Usage:
  bridge [serve]                 Start the MCP server on stdio (default)
  bridge seed                    Generate the demo databases and documents
  bridge tools                   List the MCP tools and their descriptions
  bridge call <tool> --json JSON Invoke one tool without an MCP client
  bridge --help                  Show this help
  bridge --version               Print the version

Environment:
  DEMO_DB_DIR / BRIDGE_DB_DIR       Where commerce.db, support.db and
                                 recruiting.db live (default: ./data)
  DATABASE_PATH                  Optional commerce.db override
  CONTENT_DIR / BRIDGE_CONTENT_DIR  Markdown directory (default: ./content)
  BRIDGE_ROW_LIMIT                  Query row cap, 1-500 (default: 50)

Examples:
  bridge seed
  bridge call list_documents
  bridge call search_documents --json '{"query":"sql guard","limit":3}'
  bridge call run_readonly_query --json '{"database":"commerce","sql":"SELECT status, COUNT(*) AS n FROM orders GROUP BY status"}'`;

function createContext(config: Config): ToolContext {
  return createToolContext(config);
}

function listTools(context: ToolContext, io: CliIo): number {
  const tools = createToolRegistry(context);
  const width = Math.max(...tools.map((tool) => tool.name.length));
  for (const tool of tools) {
    io.out(`${tool.name.padEnd(width)}  ${tool.description}`);
  }
  return 0;
}

interface CallArguments {
  tool: string;
  json: string;
}

function parseCallArguments(args: readonly string[]): CallArguments {
  const [tool, ...rest] = args;
  if (!tool) throw new Error("call needs a tool name");

  let json: string | undefined;
  for (let index = 0; index < rest.length; index += 1) {
    const argument = rest[index] ?? "";
    if (argument === "--json") {
      if (json !== undefined) throw new Error("--json was provided twice");
      json = rest[index + 1];
      if (json === undefined) throw new Error("--json needs a JSON object");
      index += 1;
    } else if (argument.startsWith("--json=")) {
      if (json !== undefined) throw new Error("--json was provided twice");
      json = argument.slice("--json=".length);
    } else if (json === undefined && argument.trim().startsWith("{")) {
      json = argument;
    } else {
      throw new Error(`unexpected argument: ${argument}`);
    }
  }

  return { tool, json: json ?? "{}" };
}

async function callTool(
  context: ToolContext,
  args: readonly string[],
  io: CliIo,
): Promise<number> {
  const { tool: name, json } = parseCallArguments(args);

  let input: unknown;
  try {
    input = JSON.parse(json);
  } catch (error) {
    throw new Error(
      `--json must be valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error("--json must contain a JSON object");
  }

  const tools = createToolRegistry(context);
  const tool = findTool(tools, name);
  const result = await tool.handler(input);
  io.out(JSON.stringify(result, null, 2));
  return 0;
}

function printSeedResult(
  result: ReturnType<typeof seedDemoData>,
  io: CliIo,
): number {
  io.out(`Seeded ${result.databases.length} databases in ${result.dbDir}:`);
  for (const database of result.databases) {
    io.out(
      `  ${database.name.padEnd(10)} ${String(database.rows).padStart(4)} rows  ${database.path}`,
    );
  }
  io.out(
    `Wrote ${result.documents.length} documents to ${result.contentDir}:`,
  );
  for (const document of result.documents) {
    io.out(`  ${document.slug}`);
  }
  return 0;
}

export async function main(
  argv: readonly string[] = process.argv.slice(2),
  io: CliIo = defaultIo,
): Promise<number> {
  const [command = "serve", ...args] = argv;

  if (command === "--help" || command === "-h" || command === "help") {
    io.out(HELP);
    return 0;
  }
  if (command === "--version" || command === "-v" || command === "version") {
    io.out(`${NAME} ${VERSION}`);
    return 0;
  }

  if (command === "serve") {
    if (args.length > 0) {
      throw new Error(`serve takes no arguments, got: ${args.join(" ")}`);
    }
    const config = loadConfig(io.env, io.cwd);
    await serveStdio(createContext(config));
    return 0;
  }

  if (command === "seed") {
    if (args.length > 0) {
      throw new Error(`seed takes no arguments, got: ${args.join(" ")}`);
    }
    const config = loadConfig(io.env, io.cwd);
    return printSeedResult(seedDemoData(config), io);
  }

  if (command === "tools") {
    if (args.length > 0) {
      throw new Error(`tools takes no arguments, got: ${args.join(" ")}`);
    }
    const config = loadConfig(io.env, io.cwd);
    const context = createContext(config);
    try {
      return listTools(context, io);
    } finally {
      context.databases.closeAll();
    }
  }

  if (command === "call") {
    const config = loadConfig(io.env, io.cwd);
    const context = createContext(config);
    try {
      return await callTool(context, args, io);
    } finally {
      context.databases.closeAll();
    }
  }

  throw new Error(`unknown command "${command}". Run "bridge --help".`);
}

async function run(): Promise<void> {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(
      `${NAME}: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}

function invokedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return import.meta.url === pathToFileURL(entry).href;
  }
}

if (invokedDirectly()) {
  await run();
}
