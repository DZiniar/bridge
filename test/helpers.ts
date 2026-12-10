import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Config } from "../src/config.js";

export interface TestEnvironment {
  root: string;
  config: Config;
  cleanup: () => void;
}

export function testEnvironment(overrides: Partial<Config> = {}): TestEnvironment {
  const root = mkdtempSync(join(tmpdir(), "bridge-test-"));
  const config: Config = {
    dbDir: join(root, "data"),
    contentDir: join(root, "content"),
    rowLimit: 50,
    ...overrides,
  };

  return {
    root,
    config,
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}
