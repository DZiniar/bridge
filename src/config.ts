import { resolve } from "node:path";

export interface Config {
  /** Directory that contains commerce.db, support.db and recruiting.db. */
  dbDir: string;
  /** Directory with the Markdown documents exposed by the document tools. */
  contentDir: string;
  /** Hard cap on rows returned by run_readonly_query. */
  rowLimit: number;
  /** Optional single-file override for the commerce database. */
  databasePath?: string;
}

export const DEFAULT_ROW_LIMIT = 50;
const MAX_ROW_LIMIT = 500;

function firstSet(...values: Array<string | undefined>): string | undefined {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

function parseRowLimit(raw: string | undefined): number {
  if (!raw?.trim()) return DEFAULT_ROW_LIMIT;

  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > MAX_ROW_LIMIT) {
    throw new Error(
      `BRIDGE_ROW_LIMIT must be an integer between 1 and ${MAX_ROW_LIMIT}`,
    );
  }
  return value;
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): Config {
  const dbDir = firstSet(env.BRIDGE_DB_DIR, env.DEMO_DB_DIR) ?? "./data";
  const contentDir =
    firstSet(env.BRIDGE_CONTENT_DIR, env.CONTENT_DIR) ?? "./content";
  const databasePath = firstSet(env.BRIDGE_DATABASE_PATH, env.DATABASE_PATH);

  return {
    dbDir: resolve(cwd, dbDir),
    contentDir: resolve(cwd, contentDir),
    rowLimit: parseRowLimit(env.BRIDGE_ROW_LIMIT),
    ...(databasePath ? { databasePath: resolve(cwd, databasePath) } : {}),
  };
}
