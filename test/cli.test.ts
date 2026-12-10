import { afterEach, describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { main, type CliIo } from "../src/cli.js";
import { seedDemoData } from "../src/seed.js";
import { testEnvironment, type TestEnvironment } from "./helpers.js";

let environment: TestEnvironment | undefined;

afterEach(() => {
  environment?.cleanup();
  environment = undefined;
});

function ioFor(env: TestEnvironment): {
  io: CliIo;
  lines: string[];
  errors: string[];
} {
  const lines: string[] = [];
  const errors: string[] = [];
  return {
    lines,
    errors,
    io: {
      out: (message) => lines.push(message),
      err: (message) => errors.push(message),
      env: {
        DEMO_DB_DIR: env.config.dbDir,
        CONTENT_DIR: env.config.contentDir,
        BRIDGE_ROW_LIMIT: String(env.config.rowLimit),
      },
      cwd: env.root,
    },
  };
}

function seeded(): TestEnvironment {
  environment = testEnvironment();
  seedDemoData(environment.config);
  return environment;
}

describe("bridge CLI", () => {
  it("prints help and version", async () => {
    const { io, lines } = ioFor(testEnvironment());
    expect(await main(["--help"], io)).toBe(0);
    expect(lines.join("\n")).toContain("bridge call <tool> --json JSON");

    lines.length = 0;
    expect(await main(["--version"], io)).toBe(0);
    expect(lines.join("\n")).toMatch(/^bridge \d+\.\d+\.\d+$/);
  });

  it("lists tools", async () => {
    const { io, lines } = ioFor(seeded());
    expect(await main(["tools"], io)).toBe(0);
    const output = lines.join("\n");
    expect(output).toContain("list_documents");
    expect(output).toContain("run_readonly_query");
    expect(output).toContain("render_chart");
  });

  it("calls a tool with --json and prints JSON", async () => {
    const { io, lines } = ioFor(seeded());
    const code = await main(
      [
        "call",
        "run_readonly_query",
        "--json",
        '{"database":"commerce","sql":"SELECT COUNT(*) AS n FROM orders"}',
      ],
      io,
    );
    expect(code).toBe(0);
    const output = JSON.parse(lines.join("\n")) as {
      rows: Array<{ n: number }>;
    };
    expect(output.rows[0]?.n).toBe(84);
  });

  it("supports --json=value and zero-argument tools", async () => {
    const { io, lines } = ioFor(seeded());

    expect(await main(["call", "list_documents"], io)).toBe(0);
    const listed = JSON.parse(lines.join("\n")) as { count: number };
    expect(listed.count).toBe(4);

    lines.length = 0;
    expect(
      await main(
        [
          "call",
          "search_documents",
          '--json={"query":"support","limit":1}',
        ],
        io,
      ),
    ).toBe(0);
    expect((JSON.parse(lines.join("\n")) as { count: number }).count).toBe(1);
  });

  it("seeds the demo data", async () => {
    const env = testEnvironment();
    environment = env;
    const { io, lines } = ioFor(env);
    expect(await main(["seed"], io)).toBe(0);
    expect(lines.join("\n")).toContain("Seeded 3 databases");
    expect(existsSync(join(env.config.dbDir, "commerce.db"))).toBe(true);
    expect(existsSync(join(env.config.contentDir, "bridge-overview.md"))).toBe(
      true,
    );
  });

  it("surfaces bad input as a rejected promise", async () => {
    const { io } = ioFor(seeded());
    await expect(main(["call", "missing_tool"], io)).rejects.toThrow(
      /Unknown tool/,
    );
    await expect(
      main(
        [
          "call",
          "run_readonly_query",
          "--json",
          '{"database":"commerce","sql":"DROP TABLE orders"}',
        ],
        io,
      ),
    ).rejects.toThrow(/Query rejected/);
    await expect(
      main(
        [
          "call",
          "run_readonly_query",
          "--json",
          '{"database":"commerce","sql":"SELECT 1"}',
          "trailing",
        ],
        io,
      ),
    ).rejects.toThrow(/unexpected argument/);
    await expect(main(["call", "list_documents", "--json", "{"], io)).rejects.toThrow(
      /valid JSON/,
    );
  });

  it("rejects unknown commands and extra arguments", async () => {
    const { io } = ioFor(testEnvironment());
    await expect(main(["deploy"], io)).rejects.toThrow(/unknown command/);
    await expect(main(["tools", "extra"], io)).rejects.toThrow(/no arguments/);
    await expect(main(["serve", "extra"], io)).rejects.toThrow(/no arguments/);
  });
});
