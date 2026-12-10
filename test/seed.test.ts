import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DatabaseRegistry } from "../src/database.js";
import { DEMO_DOCUMENTS, renderDocument } from "../src/demo-documents.js";
import { seedDemoData } from "../src/seed.js";
import { testEnvironment, type TestEnvironment } from "./helpers.js";

let environment: TestEnvironment | undefined;
let registry: DatabaseRegistry | undefined;

afterEach(() => {
  registry?.closeAll();
  registry = undefined;
  environment?.cleanup();
  environment = undefined;
});

describe("seedDemoData", () => {
  it("creates three databases and four matching documents", () => {
    environment = testEnvironment();
    const result = seedDemoData(environment.config);

    expect(result.databases.map((database) => database.name)).toEqual([
      "commerce",
      "support",
      "recruiting",
    ]);
    for (const database of result.databases) {
      expect(existsSync(database.path)).toBe(true);
      expect(database.rows).toBeGreaterThan(0);
    }
    expect(result.documents).toHaveLength(4);
    for (const document of DEMO_DOCUMENTS) {
      const path = join(environment.config.contentDir, `${document.slug}.md`);
      expect(readFileSync(path, "utf8")).toBe(renderDocument(document));
    }
  });

  it("writes fixed row counts that queries can rely on", () => {
    environment = testEnvironment();
    seedDemoData(environment.config);
    registry = new DatabaseRegistry(environment.config);

    const count = (database: "commerce" | "support" | "recruiting", table: string) =>
      Number(
        registry?.query(database, `SELECT COUNT(*) AS n FROM ${table}`).rows[0]?.n,
      );

    expect(count("commerce", "customers")).toBe(18);
    expect(count("commerce", "products")).toBe(16);
    expect(count("commerce", "orders")).toBe(84);
    expect(count("support", "agents")).toBe(8);
    expect(count("support", "tickets")).toBe(60);
    expect(count("recruiting", "roles")).toBe(7);
    expect(count("recruiting", "candidates")).toBe(26);
    expect(count("recruiting", "applications")).toBe(42);
  });

  it("is deterministic across repeated runs", () => {
    environment = testEnvironment();
    seedDemoData(environment.config);
    registry = new DatabaseRegistry(environment.config);
    const first = registry.query(
      "commerce",
      "SELECT id, status, total_cents FROM orders ORDER BY id",
    );
    registry.closeAll();

    seedDemoData(environment.config);
    registry = new DatabaseRegistry(environment.config);
    const second = registry.query(
      "commerce",
      "SELECT id, status, total_cents FROM orders ORDER BY id",
    );
    expect(second.rows).toEqual(first.rows);
    expect(
      readFileSync(join(environment.config.contentDir, "data-handling.md"), "utf8"),
    ).toContain("Demo data");
  });

  it("uses DATABASE_PATH for commerce only", () => {
    environment = testEnvironment();
    const override = join(environment.root, "elsewhere", "shop.db");
    seedDemoData({ ...environment.config, databasePath: override });

    expect(existsSync(override)).toBe(true);
    expect(existsSync(join(environment.config.dbDir, "commerce.db"))).toBe(false);
    expect(existsSync(join(environment.config.dbDir, "support.db"))).toBe(true);
  });
});
