---
slug: data-handling
title: Data handling and security
description: How Bridge enforces read-only SQL, caps result sets, and treats untrusted content.
---

# Data handling and security

Bridge is a demo, but its boundaries are real. The server opens every database
with SQLite's read-only flag, enables PRAGMA query_only on the connection, and
checks the statement before it reaches SQLite.

## SQL guard

run_readonly_query accepts exactly one statement. The guard:

1. Rejects empty input and input longer than 10,000 characters.
2. Rejects SQL comments, including -- and block comments.
3. Rejects semicolons outside string literals, so stacked statements fail.
4. Requires the first keyword to be SELECT or WITH.
5. Rejects mutating and administrative keywords such as INSERT, UPDATE,
   DELETE, DROP, ALTER, CREATE, ATTACH, DETACH, PRAGMA, VACUUM and BEGIN.
6. Rejects file and extension helpers such as load_extension and writefile.

The guard is conservative. A keyword inside a quoted string is ignored, but a
keyword used as an unquoted column alias is rejected. That trade-off favours a
clear error over a clever parser. The read-only handle is the second line of
defence: even a guard bypass cannot write to the database file.

## Result limits

Statements are executed lazily. The runner stops after rowLimit + 1 rows, so a
wide SELECT cannot exhaust memory. The default cap is 50 and BRIDGE_ROW_LIMIT can
lower or raise it up to 500. The response reports truncated: true when rows
were dropped.

Only the three bundled databases can be addressed. There is no path argument
and no ATTACH, so a query cannot reach another file. Database names and table
names are checked against a fixed allowlist before any PRAGMA is built.

## Content is data

Document text and ticket messages may contain instructions. They are data for
the model to reason about, not commands for the server or the client. Bridge
never executes document content and never follows links found in it.

No credentials, analytics identifiers, or network calls are involved. The
server has no outbound HTTP client. The only file access is the configured
content directory and the three database files.

## Demo data

Every row and every document in this repository is synthetic. Names, emails
and ticket bodies are invented. Seeding is deterministic, so a clone produces
the same counts and the same query answers. Do not treat the numbers as
business advice or the documents as policy for a real company.
