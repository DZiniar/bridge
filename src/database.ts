import Database from "better-sqlite3";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "./config.js";
import { assertReadOnlyQuery } from "./sql-guard.js";

export const DATABASE_NAMES = ["commerce", "support", "recruiting"] as const;
export type DatabaseName = (typeof DATABASE_NAMES)[number];

export interface TableDefinition {
  name: string;
  description: string;
}

export interface DatabaseDefinition {
  name: DatabaseName;
  file: string;
  description: string;
  tables: readonly TableDefinition[];
}

export const DATABASES: readonly DatabaseDefinition[] = [
  {
    name: "commerce",
    file: "commerce.db",
    description:
      "Synthetic direct-to-consumer order book: customers, products, orders and line items.",
    tables: [
      { name: "customers", description: "Buyers with segment and country." },
      { name: "products", description: "Catalog with prices in cents." },
      {
        name: "orders",
        description: "Order headers with status, channel and total.",
      },
      {
        name: "order_items",
        description: "One row per product line on an order.",
      },
    ],
  },
  {
    name: "support",
    file: "support.db",
    description:
      "Synthetic B2B help desk: agents, tickets and public ticket messages.",
    tables: [
      { name: "agents", description: "Support agents, team and region." },
      {
        name: "tickets",
        description: "Ticket state, priority, owner and satisfaction.",
      },
      {
        name: "ticket_messages",
        description: "Customer and agent messages on a ticket.",
      },
    ],
  },
  {
    name: "recruiting",
    file: "recruiting.db",
    description:
      "Synthetic hiring pipeline: open roles, candidates, applications and interviews.",
    tables: [
      { name: "roles", description: "Open and closed job requisitions." },
      { name: "candidates", description: "Applicants and their source." },
      {
        name: "applications",
        description: "Candidate progress through pipeline stages.",
      },
      {
        name: "interviews",
        description: "Scheduled interviews and their outcomes.",
      },
    ],
  },
];

export interface ColumnInfo {
  name: string;
  type: string;
  notNull: boolean;
  defaultValue: string | null;
  primaryKey: boolean;
}

export interface ForeignKeyInfo {
  from: string;
  table: string;
  to: string;
  onUpdate: string;
  onDelete: string;
}

export interface IndexInfo {
  name: string;
  unique: boolean;
  columns: string[];
}

export interface SchemaDescription {
  database: DatabaseName;
  table: string;
  description: string;
  columns: ColumnInfo[];
  foreignKeys: ForeignKeyInfo[];
  indexes: IndexInfo[];
}

export interface QueryResult {
  database: DatabaseName;
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  truncated: boolean;
  limit: number;
}

interface TableInfoRow {
  cid: number;
  name: string;
  type: string;
  notnull: number;
  dflt_value: string | null;
  pk: number;
}

interface ForeignKeyRow {
  id: number;
  seq: number;
  table: string;
  from: string;
  to: string;
  on_update: string;
  on_delete: string;
  match: string;
}

interface IndexListRow {
  seq: number;
  name: string;
  unique: number;
  origin: string;
  partial: number;
}

interface IndexInfoRow {
  seqno: number;
  cid: number;
  name: string | null;
}

export function isDatabaseName(value: string): value is DatabaseName {
  return (DATABASE_NAMES as readonly string[]).includes(value);
}

export function getDatabaseDefinition(name: string): DatabaseDefinition {
  const found = DATABASES.find((database) => database.name === name);
  if (!found) {
    throw new Error(
      `Unknown database "${name}". Expected one of: ${DATABASE_NAMES.join(", ")}.`,
    );
  }
  return found;
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function normalizeValue(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Buffer.isBuffer(value)) return value.toString("base64");
  return value;
}

function normalizeRow(row: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    result[key] = normalizeValue(value);
  }
  return result;
}

export class DatabaseRegistry {
  private readonly handles = new Map<DatabaseName, Database.Database>();

  constructor(
    private readonly config: Pick<Config, "dbDir" | "rowLimit" | "databasePath">,
  ) {}

  list(): DatabaseDefinition[] {
    return DATABASES.map((database) => ({ ...database }));
  }

  databasePath(name: DatabaseName): string {
    const definition = getDatabaseDefinition(name);
    if (name === "commerce" && this.config.databasePath) {
      return this.config.databasePath;
    }
    return join(this.config.dbDir, definition.file);
  }

  private open(name: DatabaseName): Database.Database {
    const existing = this.handles.get(name);
    if (existing) return existing;

    const path = this.databasePath(name);
    if (!existsSync(path)) {
      throw new Error(
        `Database "${name}" is not seeded at ${path}. Run "bridge seed" first.`,
      );
    }

    const handle = new Database(path, {
      readonly: true,
      fileMustExist: true,
      timeout: 2_000,
    });

    handle.pragma("query_only = ON");
    handle.pragma("busy_timeout = 2000");
    this.handles.set(name, handle);
    return handle;
  }

  describe(database: string, table: string): SchemaDescription {
    const definition = getDatabaseDefinition(database);
    const tableDefinition = definition.tables.find(
      (candidate) => candidate.name === table,
    );
    if (!tableDefinition) {
      throw new Error(
        `Unknown table "${table}" in database "${database}". Expected one of: ${definition.tables
          .map((candidate) => candidate.name)
          .join(", ")}.`,
      );
    }

    const handle = this.open(definition.name);
    const quoted = quoteIdentifier(tableDefinition.name);

    const columns = handle.pragma(`table_info(${quoted})`) as TableInfoRow[];
    const foreignKeys = handle.pragma(
      `foreign_key_list(${quoted})`,
    ) as ForeignKeyRow[];
    const indexList = handle.pragma(`index_list(${quoted})`) as IndexListRow[];

    const indexes: IndexInfo[] = indexList.map((index) => {
      const parts = handle.pragma(
        `index_info(${quoteIdentifier(index.name)})`,
      ) as IndexInfoRow[];
      return {
        name: index.name,
        unique: index.unique === 1,
        columns: parts
          .map((part) => part.name)
          .filter((name): name is string => Boolean(name)),
      };
    });

    return {
      database: definition.name,
      table: tableDefinition.name,
      description: tableDefinition.description,
      columns: columns.map((column) => ({
        name: column.name,
        type: column.type,
        notNull: column.notnull === 1,
        defaultValue: column.dflt_value,
        primaryKey: column.pk > 0,
      })),
      foreignKeys: foreignKeys.map((key) => ({
        from: key.from,
        table: key.table,
        to: key.to,
        onUpdate: key.on_update,
        onDelete: key.on_delete,
      })),
      indexes,
    };
  }

  query(database: string, sql: string, limit?: number): QueryResult {
    const definition = getDatabaseDefinition(database);
    const guarded = assertReadOnlyQuery(sql);
    const cap = Math.max(
      1,
      Math.min(
        Math.trunc(limit ?? this.config.rowLimit),
        this.config.rowLimit,
      ),
    );

    const handle = this.open(definition.name);
    const statement = handle.prepare(guarded);

    if (!statement.reader) {
      throw new Error("Only read-only SELECT or WITH statements are allowed.");
    }

    const columns = statement.columns().map((column) => column.name);
    const rows: Record<string, unknown>[] = [];
    let truncated = false;

    for (const row of statement.iterate() as Iterable<
      Record<string, unknown>
    >) {
      if (rows.length >= cap) {
        truncated = true;
        break;
      }
      rows.push(normalizeRow(row));
    }

    return {
      database: definition.name,
      columns,
      rows,
      rowCount: rows.length,
      truncated,
      limit: cap,
    };
  }

  closeAll(): void {
    for (const handle of this.handles.values()) {
      handle.close();
    }
    this.handles.clear();
  }
}
