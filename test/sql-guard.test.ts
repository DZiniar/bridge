import { describe, expect, it } from "vitest";
import {
  MAX_QUERY_LENGTH,
  SqlGuardError,
  assertReadOnlyQuery,
} from "../src/sql-guard.js";

describe("assertReadOnlyQuery", () => {
  it("accepts SELECT, WITH and a single trailing semicolon", () => {
    expect(assertReadOnlyQuery("SELECT 1")).toBe("SELECT 1");
    expect(assertReadOnlyQuery("  SELECT 1;  ")).toBe("SELECT 1");
    expect(
      assertReadOnlyQuery(
        "WITH paid AS (SELECT * FROM orders WHERE status = 'paid') SELECT COUNT(*) FROM paid",
      ),
    ).toContain("WITH paid");
  });

  it("ignores semicolons, comments and keywords inside quoted values", () => {
    expect(assertReadOnlyQuery("SELECT ';' AS semicolon")).toContain("';'");
    expect(assertReadOnlyQuery("SELECT '-- not a comment' AS note")).toContain(
      "-- not a comment",
    );
    expect(assertReadOnlyQuery("SELECT 'drop table orders' AS note")).toContain(
      "drop table orders",
    );
    expect(assertReadOnlyQuery('SELECT "delete" AS "update"')).toContain(
      '"delete"',
    );
    expect(assertReadOnlyQuery("SELECT [drop] FROM [orders]")).toContain("[drop]");
  });

  it("rejects empty and overlong statements", () => {
    expect(() => assertReadOnlyQuery("   ")).toThrow(SqlGuardError);
    expect(() => assertReadOnlyQuery(";")).toThrow(/empty/);
    expect(() =>
      assertReadOnlyQuery(`SELECT '${"x".repeat(MAX_QUERY_LENGTH)}'`),
    ).toThrow(/longer than/);
  });

  it("rejects comments in code position", () => {
    expect(() => assertReadOnlyQuery("SELECT 1 -- trailing")).toThrow(
      /comments are not allowed/,
    );
    expect(() => assertReadOnlyQuery("SELECT /* hidden */ 1")).toThrow(
      /comments are not allowed/,
    );
  });

  it("rejects stacked statements", () => {
    expect(() => assertReadOnlyQuery("SELECT 1; SELECT 2")).toThrow(
      /only one statement/,
    );
    expect(() => assertReadOnlyQuery("SELECT 1;;")).toThrow(/only one statement/);
  });

  it("requires SELECT or WITH as the first keyword", () => {
    expect(() => assertReadOnlyQuery("DELETE FROM orders")).toThrow(
      /must start with SELECT or WITH/,
    );
    expect(() => assertReadOnlyQuery("EXPLAIN SELECT 1")).toThrow(
      /must start with SELECT or WITH/,
    );
  });

  it("rejects mutating and administrative keywords", () => {
    const statements = [
      "WITH x AS (SELECT 1) INSERT INTO orders DEFAULT VALUES",
      "WITH x AS (SELECT 1) UPDATE orders SET status = 'paid'",
      "WITH x AS (SELECT 1) DELETE FROM orders",
      "SELECT * FROM orders; DROP TABLE orders",
      "SELECT load_extension('evil')",
      "SELECT writefile('/tmp/x', 'data')",
      "PRAGMA query_only = OFF",
      "ATTACH DATABASE '/tmp/other.db' AS other",
    ];
    for (const statement of statements) {
      expect(() => assertReadOnlyQuery(statement), statement).toThrow(
        SqlGuardError,
      );
    }
  });

  it("rejects unterminated quotes, null bytes and non-strings", () => {
    expect(() => assertReadOnlyQuery("SELECT 'oops")).toThrow(/unterminated/);
    expect(() => assertReadOnlyQuery("SELECT [oops")).toThrow(/unterminated/);
    expect(() => assertReadOnlyQuery("SELECT 1\0")).toThrow(/null byte/);
    expect(() =>
      assertReadOnlyQuery(42 as unknown as string),
    ).toThrow(/must be a string/);
  });
});
