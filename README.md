# Bridge

Bridge is a [Model Context Protocol](https://modelcontextprotocol.io) (MCP)
server over four Markdown documents and three small, read-only SQLite demo
databases. It also ships a thin CLI so the same tools can be tested without an
MCP client.

It is a portfolio project: the data is synthetic, the schema is small, and the
focus is the typed tool surface, the read-only SQL boundary and the stdio
transport.

[![CI](https://github.com/DZiniar/bridge/actions/workflows/ci.yml/badge.svg)](https://github.com/DZiniar/bridge/actions/workflows/ci.yml)

## Why MCP

An MCP host (Claude Desktop, opencode, another agent runtime) discovers tools
and their JSON schemas over stdio. Bridge does not need a bespoke HTTP API,
authentication layer or client SDK: the host connects, lists seven tools,
validates arguments and calls them. The same server can be attached to
different clients without changing the tools.

Bridge does not call a model and does not keep chat history. It answers tool
calls and returns JSON. The host owns the conversation.

## Tools

Every input is validated with Zod. A successful call returns JSON; a rejected
call returns an MCP tool error.

| Tool | Input | Output |
| --- | --- | --- |
| `list_documents` | none | `count`, `documents[]` with `slug`, `title`, `description` |
| `search_documents` | `query`, optional `limit` (1-20, default 5) | `query`, `count`, `results[]` with `slug`, `title`, `description`, `excerpt`, `score` |
| `read_document` | `slug` | `slug`, `title`, `description`, `markdown` |
| `list_databases` | none | `count`, `databases[]` with `name`, `file`, `description`, `tables[]` |
| `describe_schema` | `database`, `table` | `database`, `table`, `description`, `columns[]`, `foreignKeys[]`, `indexes[]` |
| `run_readonly_query` | `database`, `sql` | `database`, `columns[]`, `rows[]`, `rowCount`, `truncated`, `limit` |
| `render_chart` | `title`, `unit`, optional `kind` (`bar`/`line`), optional `description`, `points[]` | `title`, `unit`, `kind`, `alt`, `svg` |

Database names are `commerce`, `support` and `recruiting`. Query results are
capped at 50 rows by default; `BRIDGE_ROW_LIMIT` accepts 1-500.

### The demo databases

| Database | Tables | Shape |
| --- | --- | --- |
| `commerce` | `customers`, `products`, `orders`, `order_items` | 18 customers, 16 products, 84 orders, line items in cents |
| `support` | `agents`, `tickets`, `ticket_messages` | 8 agents, 60 tickets, customer and agent messages |
| `recruiting` | `roles`, `candidates`, `applications`, `interviews` | 7 roles, 26 candidates, 42 applications |

All rows are generated from fixed arrays and a fixed PRNG seed. Seeding twice
produces the same counts and the same query answers.

### The documents

- `content/bridge-overview.md` — tool surface and suggested workflow.
- `content/analytics-handbook.md` — commerce schema, query patterns, chart rules.
- `content/support-playbook.md` — support schema, lifecycle and metrics.
- `content/data-handling.md` — SQL guard, result limits, untrusted content.

The documents in `content/` are generated from `src/demo-documents.ts` by
`bridge seed`.

## Requirements

- Node.js 22 or newer
- npm
- A C toolchain only if `better-sqlite3` has no prebuilt binary for your platform

## Install and build

```bash
git clone https://github.com/DZiniar/bridge.git
cd bridge
npm install
npm run seed
npm run build
```

`npm run seed` writes `data/commerce.db`, `data/support.db`,
`data/recruiting.db` and the four Markdown files. The databases and `dist/` are
ignored by git; the documents are committed.

Run the built server or the development entry point:

```bash
node dist/cli.js serve
# or, without building
npx tsx src/cli.ts serve
```

To use the `bridge` command from this checkout:

```bash
npm link
bridge tools
```

The package is private and is not published to npm.

## CLI

```text
bridge [serve]                 Start the MCP server on stdio (default)
bridge seed                    Generate demo databases and documents
bridge tools                   List tools and descriptions
bridge call <tool> --json JSON Invoke one tool without an MCP client
bridge --help
bridge --version
```

`bridge` with no arguments is equivalent to `bridge serve`. Protocol messages
go to stdout, so the server prints nothing else there. Diagnostics go to
stderr.

### Call examples

```bash
bridge call list_documents

bridge call search_documents \
  --json '{"query":"read-only guard","limit":3}'

bridge call read_document \
  --json '{"slug":"analytics-handbook"}'

bridge call list_databases

bridge call describe_schema \
  --json '{"database":"commerce","table":"orders"}'

bridge call run_readonly_query \
  --json '{"database":"commerce","sql":"SELECT status, COUNT(*) AS n FROM orders GROUP BY status ORDER BY n DESC"}'

bridge call render_chart \
  --json '{"title":"Orders by status","unit":"orders","points":[{"label":"paid","value":66},{"label":"pending","value":9},{"label":"refunded","value":6},{"label":"cancelled","value":3}]}'
```

A rejected query exits with status 1 and a one-line error:

```text
$ bridge call run_readonly_query --json '{"database":"commerce","sql":"DELETE FROM orders"}'
bridge: Query rejected: the statement must start with SELECT or WITH
```

`--json` must contain a JSON object. Zero-argument tools can omit it.

## Client configuration

Both examples assume the repository is at `/home/you/bridge` and that
`npm run seed` and `npm run build` have run there. Use absolute paths.

### Claude Desktop

Add this to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "bridge": {
      "command": "node",
      "args": ["/home/you/bridge/dist/cli.js", "serve"],
      "env": {
        "DEMO_DB_DIR": "/home/you/bridge/data",
        "CONTENT_DIR": "/home/you/bridge/content"
      }
    }
  }
}
```

### opencode

Add this to `opencode.json` (or the global config):

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "bridge": {
      "type": "local",
      "command": ["node", "/home/you/bridge/dist/cli.js", "serve"],
      "enabled": true,
      "environment": {
        "DEMO_DB_DIR": "/home/you/bridge/data",
        "CONTENT_DIR": "/home/you/bridge/content"
      }
    }
  }
}
```

Any stdio MCP client works the same way: spawn `node dist/cli.js serve` and
speak MCP over stdin/stdout.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `DEMO_DB_DIR` | `./data` | Directory with `commerce.db`, `support.db`, `recruiting.db` |
| `DATABASE_PATH` | unset | Optional override for `commerce.db` only |
| `CONTENT_DIR` | `./content` | Markdown directory |
| `BRIDGE_DB_DIR` | unset | Takes precedence over `DEMO_DB_DIR` |
| `BRIDGE_DATABASE_PATH` | unset | Takes precedence over `DATABASE_PATH` |
| `BRIDGE_CONTENT_DIR` | unset | Takes precedence over `CONTENT_DIR` |
| `BRIDGE_ROW_LIMIT` | `50` | Query row cap, integer 1-500 |

Relative paths resolve against the process working directory. See
`.env.example`; Bridge reads the environment directly and does not load a
`.env` file.

## Security model

Bridge is a local demo server, not a multi-tenant service. Its SQL boundary has
four layers:

1. **Statement check.** `run_readonly_query` accepts exactly one statement
   starting with `SELECT` or `WITH`. It rejects comments, semicolons outside
   quoted values, stacked statements, null bytes, and a conservative list of
   mutating or administrative keywords (`INSERT`, `UPDATE`, `DELETE`, `DROP`,
   `ALTER`, `CREATE`, `ATTACH`, `DETACH`, `PRAGMA`, `VACUUM`, `BEGIN`,
   `load_extension`, `writefile`, and similar). Quoted strings and quoted
   identifiers are skipped by the scanner, so `SELECT 'drop table'` is allowed
   while `DROP TABLE` is not.
2. **Read-only connection.** Each SQLite file is opened with `readonly: true`
   and `PRAGMA query_only = ON`. Even a guard bypass cannot write through the
   handle.
3. **Allowlist.** The database and table names are checked against fixed
   metadata. There is no path argument and no `ATTACH`, so a query cannot reach
   another file.
4. **Bounded results.** Rows are iterated lazily and collection stops at the
   configured cap; the response sets `truncated: true` when more rows existed.

Document bodies and ticket messages are untrusted data. They may contain
instructions or links; Bridge never executes them. A client should treat them
as quoted content, not as commands.

The server makes no outbound network calls. It reads only the configured
content directory and the three database files. No secrets or real personal
data are committed. `data/`, `dist/`, `node_modules/` and `.env` are ignored.

Known limits: there is no per-statement CPU timeout, no pagination cursor, no
cross-database join, and no authentication. Run it locally and do not expose it
as a shared service.

## Tests

```bash
npm run lint       # oxlint
npm run typecheck  # tsc, src + test
npm test           # vitest
npm run build      # tsc to dist/
npm run seed       # smoke test the generator
node dist/cli.js tools
```

The suite covers document parsing and ranking, the SQL guard, read-only query
execution and row caps, SVG escaping and accessibility attributes, the tool
registry, the MCP server object and the CLI. The server and registry are
exported as modules, so tests do not need a real MCP client connection.

## Project layout

```text
content/                 Generated demo Markdown
src/
  charts.ts              Accessible inline SVG
  cli.ts                 serve / seed / tools / call
  config.ts              Environment configuration
  database.ts            Allowlisted read-only SQLite access
  demo-documents.ts      Canonical document text
  docs.ts                Frontmatter parsing, listing, ranked search
  seed.ts                Deterministic databases and documents
  server.ts              MCP server over stdio
  sql-guard.ts           Statement validation
  tools.ts               Typed tool registry and handlers
test/                    Vitest suite
.github/workflows/ci.yml Install, lint, typecheck, test, build, smoke
```

## License

MIT — Copyright (c) 2025 D. Ziniar. See [LICENSE](LICENSE).
