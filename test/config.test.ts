import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { DEFAULT_ROW_LIMIT, loadConfig } from "../src/config.js";

const cwd = fileURLToPath(new URL("../", import.meta.url));

describe("loadConfig", () => {
  it("uses stable defaults relative to the working directory", () => {
    const config = loadConfig({}, cwd);
    expect(config.dbDir).toBe(`${cwd.replace(/\/$/, "")}/data`);
    expect(config.contentDir).toBe(`${cwd.replace(/\/$/, "")}/content`);
    expect(config.rowLimit).toBe(DEFAULT_ROW_LIMIT);
    expect(config.databasePath).toBeUndefined();
  });

  it("reads DEMO_DB_DIR, CONTENT_DIR and DATABASE_PATH", () => {
    const config = loadConfig(
      {
        DEMO_DB_DIR: "var/db",
        CONTENT_DIR: "docs",
        DATABASE_PATH: "var/commerce.db",
        BRIDGE_ROW_LIMIT: "12",
      },
      "/srv/bridge",
    );
    expect(config.dbDir).toBe("/srv/bridge/var/db");
    expect(config.contentDir).toBe("/srv/bridge/docs");
    expect(config.databasePath).toBe("/srv/bridge/var/commerce.db");
    expect(config.rowLimit).toBe(12);
  });

  it("gives BRIDGE_ aliases precedence", () => {
    const config = loadConfig(
      {
        DEMO_DB_DIR: "ignored",
        BRIDGE_DB_DIR: "chosen",
        CONTENT_DIR: "ignored-docs",
        BRIDGE_CONTENT_DIR: "chosen-docs",
        DATABASE_PATH: "ignored.db",
        BRIDGE_DATABASE_PATH: "chosen.db",
      },
      "/tmp/work",
    );
    expect(config.dbDir).toBe("/tmp/work/chosen");
    expect(config.contentDir).toBe("/tmp/work/chosen-docs");
    expect(config.databasePath).toBe("/tmp/work/chosen.db");
  });

  it("rejects a row limit outside 1..500 or a non-integer", () => {
    expect(() => loadConfig({ BRIDGE_ROW_LIMIT: "0" }, cwd)).toThrow(/between 1 and 500/);
    expect(() => loadConfig({ BRIDGE_ROW_LIMIT: "501" }, cwd)).toThrow(/between 1 and 500/);
    expect(() => loadConfig({ BRIDGE_ROW_LIMIT: "2.5" }, cwd)).toThrow(/integer/);
    expect(() => loadConfig({ BRIDGE_ROW_LIMIT: "lots" }, cwd)).toThrow(/integer/);
  });

  it("accepts the upper row limit and ignores blank aliases", () => {
    const config = loadConfig(
      { BRIDGE_ROW_LIMIT: "500", BRIDGE_DB_DIR: "   ", DEMO_DB_DIR: "db" },
      "/tmp/work",
    );
    expect(config.rowLimit).toBe(500);
    expect(config.dbDir).toBe("/tmp/work/db");
  });
});
