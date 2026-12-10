import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { DatabaseRegistry } from "../src/database.js";
import { seedDemoData } from "../src/seed.js";
import { SqlGuardError } from "../src/sql-guard.js";
import { testEnvironment, type TestEnvironment } from "./helpers.js";

let environment: TestEnvironment | undefined;
let registry: DatabaseRegistry | undefined;

afterEach(() => {
  registry?.closeAll();
  registry = undefined;
  environment?.cleanup();
  environment = undefined;
});

function seeded(): { config: TestEnvironment["config"]; registry: DatabaseRegistry } {
  environment = testEnvironment();
  seedDemoData(environment.config);
  registry = new DatabaseRegistry(environment.config);
  return { config: environment.config, registry };
}

describe("DatabaseRegistry", () => {
  it("lists the three databases and their tables", () => {
    const { registry: db } = seeded();
    const databases = db.list();
    expect(databases.map((database) => database.name)).toEqual([
      "commerce",
      "support",
      "recruiting",
    ]);
    expect(databases[0]?.tables.map((table) => table.name)).toEqual([
      "customers",
      "products",
      "orders",
      "order_items",
    ]);
  });

  it("describes columns, foreign keys and indexes", () => {
    const { registry: db } = seeded();
    const schema = db.describe("commerce", "orders");
    const columns = schema.columns.map((column) => column.name);
    expect(columns).toEqual([
      "id",
      "customer_id",
      "order_date",
      "status",
      "channel",
      "total_cents",
    ]);
    expect(schema.columns.find((column) => column.name === "id")?.primaryKey).toBe(
      true,
    );
    expect(schema.columns.find((column) => column.name === "total_cents")?.notNull).toBe(
      true,
    );
    expect(schema.foreignKeys).toContainEqual({
      from: "customer_id",
      table: "customers",
      to: "id",
      onUpdate: "NO ACTION",
      onDelete: "NO ACTION",
    });
    expect(schema.indexes.some((index) => index.columns[0] === "customer_id")).toBe(
      true,
    );
  });

  it("runs one SELECT and returns named rows", () => {
    const { registry: db } = seeded();
    const result = db.query(
      "commerce",
      "SELECT status, COUNT(*) AS n FROM orders GROUP BY status ORDER BY n DESC;",
    );
    expect(result.columns).toEqual(["status", "n"]);
    expect(result.rowCount).toBe(4);
    expect(result.truncated).toBe(false);
    expect(result.limit).toBe(50);
    expect(result.rows[0]).toMatchObject({ status: "paid" });
  });

  it("caps rows lazily and reports truncation", () => {
    const { registry: db } = seeded();
    const all = db.query("commerce", "SELECT * FROM orders", 5);
    expect(all.rows).toHaveLength(5);
    expect(all.rowCount).toBe(5);
    expect(all.truncated).toBe(true);
    expect(all.limit).toBe(5);

    const exact = db.query("commerce", "SELECT * FROM orders LIMIT 5", 5);
    expect(exact.rows).toHaveLength(5);
    expect(exact.rowCount).toBe(5);
  });

  it("never returns more than the configured cap", () => {
    environment = testEnvironment({ rowLimit: 7 });
    seedDemoData(environment.config);
    registry = new DatabaseRegistry(environment.config);
    const result = registry.query("support", "SELECT * FROM ticket_messages", 100);
    expect(result.limit).toBe(7);
    expect(result.rows).toHaveLength(7);
    expect(result.truncated).toBe(true);
  });

  it("rejects writes, stacked statements and comments before execution", () => {
    const { registry: db } = seeded();
    expect(() => db.query("commerce", "DELETE FROM orders")).toThrow(SqlGuardError);
    expect(() => db.query("commerce", "SELECT 1; DROP TABLE orders")).toThrow(
      /one statement/,
    );
    expect(() => db.query("commerce", "SELECT * FROM orders -- all")).toThrow(
      /comments/,
    );
  });

  it("rejects unknown databases and tables with useful messages", () => {
    const { registry: db } = seeded();
    expect(() => db.describe("finance", "orders")).toThrow(/Unknown database/);
    expect(() => db.describe("commerce", "invoices")).toThrow(/Unknown table/);
    expect(() => db.query("commerce", "SELECT * FROM invoices")).toThrow(
      /no such table/i,
    );
  });

  it("refuses to open an unseeded database", () => {
    environment = testEnvironment();
    const db = new DatabaseRegistry(environment.config);
    registry = db;
    expect(() => db.query("commerce", "SELECT 1")).toThrow(/bridge seed/);
    expect(existsSync(environment.config.dbDir)).toBe(false);
  });

  it("honours the commerce database path override", () => {
    environment = testEnvironment();
    const override = `${environment.root}/custom-commerce.db`;
    environment.config.databasePath = override;
    seedDemoData(environment.config);
    expect(existsSync(override)).toBe(true);
    const db = new DatabaseRegistry(environment.config);
    registry = db;
    expect(db.query("commerce", "SELECT COUNT(*) AS n FROM orders").rows[0]).toEqual(
      { n: 84 },
    );
  });

  it("supports WITH queries and quoted read-only values", () => {
    const { registry: db } = seeded();
    const result = db.query(
      "support",
      "WITH open_tickets AS (SELECT * FROM tickets WHERE status = 'open') SELECT COUNT(*) AS n FROM open_tickets",
    );
    expect(Number(result.rows[0]?.n)).toBeGreaterThan(0);
    const literal = db.query("commerce", "SELECT ';' AS value");
    expect(literal.rows[0]).toEqual({ value: ";" });
  });
});
