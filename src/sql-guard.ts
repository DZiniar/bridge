/** Maximum accepted statement length. */
export const MAX_QUERY_LENGTH = 10_000;

/**
 * Keywords that cannot appear as unquoted tokens in a read-only statement.
 * The list is deliberately conservative; a false rejection is cheaper than a
 * missed write.
 */
export const FORBIDDEN_KEYWORDS: ReadonlySet<string> = new Set([
  "ALTER",
  "ANALYZE",
  "ATTACH",
  "BEGIN",
  "COMMIT",
  "CREATE",
  "DELETE",
  "DETACH",
  "DROP",
  "END",
  "GRANT",
  "INSERT",
  "LOAD_EXTENSION",
  "PRAGMA",
  "REINDEX",
  "RELEASE",
  "REPLACE",
  "REVOKE",
  "ROLLBACK",
  "SAVEPOINT",
  "TRUNCATE",
  "UPDATE",
  "UPSERT",
  "VACUUM",
  "WRITEFILE",
]);

export class SqlGuardError extends Error {
  override readonly name = "SqlGuardError";
}

function fail(message: string): never {
  throw new SqlGuardError(`Query rejected: ${message}`);
}

function isWordStart(char: string): boolean {
  return /[A-Za-z_]/.test(char);
}

function isWordPart(char: string): boolean {
  return /[A-Za-z0-9_$]/.test(char);
}

/** Skip a single-, double- or backtick-quoted value, handling doubled quotes. */
function skipQuoted(sql: string, start: number, quote: string): number {
  let index = start + 1;
  while (index < sql.length) {
    if (sql[index] === quote) {
      if (sql[index + 1] === quote) {
        index += 2;
        continue;
      }
      return index + 1;
    }
    index += 1;
  }
  return fail("unterminated string literal");
}

function skipBracket(sql: string, start: number): number {
  const end = sql.indexOf("]", start + 1);
  if (end === -1) fail("unterminated quoted identifier");
  return end + 1;
}

/**
 * Validate that `input` is one read-only SQLite statement.
 * Returns the statement with an optional trailing semicolon removed.
 */
export function assertReadOnlyQuery(input: string): string {
  if (typeof input !== "string") fail("query must be a string");

  let sql = input.trim();
  if (!sql) fail("query is empty");
  if (sql.length > MAX_QUERY_LENGTH) {
    fail(`query is longer than ${MAX_QUERY_LENGTH} characters`);
  }
  if (sql.includes("\0")) fail("query contains a null byte");

  if (sql.endsWith(";")) sql = sql.slice(0, -1).trimEnd();
  if (!sql) fail("query is empty");

  const tokens: string[] = [];
  let index = 0;

  while (index < sql.length) {
    const char = sql[index] ?? "";

    if (char === "'" || char === '"' || char === "`") {
      index = skipQuoted(sql, index, char);
      continue;
    }
    if (char === "[") {
      index = skipBracket(sql, index);
      continue;
    }
    if (char === "-" && sql[index + 1] === "-") {
      fail("SQL comments are not allowed");
    }
    if (char === "/" && sql[index + 1] === "*") {
      fail("SQL comments are not allowed");
    }
    if (char === ";") {
      fail("only one statement is allowed");
    }
    if (isWordStart(char)) {
      let end = index + 1;
      while (end < sql.length && isWordPart(sql[end] ?? "")) end += 1;
      tokens.push(sql.slice(index, end).toUpperCase());
      index = end;
      continue;
    }

    index += 1;
  }

  const first = tokens[0];
  if (first !== "SELECT" && first !== "WITH") {
    fail("the statement must start with SELECT or WITH");
  }

  for (const token of tokens) {
    if (FORBIDDEN_KEYWORDS.has(token)) {
      fail(`keyword "${token}" is not allowed`);
    }
  }

  return sql;
}
