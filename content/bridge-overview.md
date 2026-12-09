---
slug: bridge-overview
title: Bridge overview
description: What Bridge is, which MCP tools it exposes, and how a client should use them.
---

# Bridge overview

Bridge is a small Model Context Protocol (MCP) server. It gives an AI client a
narrow, typed surface over four saved Markdown documents and three read-only
SQLite demo databases. The client decides what to ask; Bridge decides what is
safe to answer.

The server speaks MCP over stdio. One process serves one client session. It
does not call a model, keep chat history, or stream tokens. That work belongs
to the host application.

## Tool surface

| Tool | Purpose |
| --- | --- |
| list_documents | List the document slugs, titles and one-line descriptions. |
| search_documents | Rank excerpts for a query without loading whole documents. |
| read_document | Return the full Markdown for one slug. |
| list_databases | List the three demo databases and their tables. |
| describe_schema | Return columns, keys and indexes for one table. |
| run_readonly_query | Run exactly one SELECT or WITH statement, capped at 50 rows. |
| render_chart | Turn a title, unit and points into accessible inline SVG. |

All inputs are validated with Zod. All results are JSON text content, so a
client can show the data or feed it back to a model without a second format.

## Suggested workflow

1. Call list_documents or search_documents to find context.
2. Call read_document for the whole page once a slug looks relevant.
3. Call list_databases and describe_schema before writing SQL.
4. Call run_readonly_query with one statement. Treat an empty result as an
   answer, not as an error.
5. Call render_chart with the rows you want to visualise.

## Documents versus data

The documents explain conventions and vocabulary. The databases hold the
facts. A question such as "which support team closed the most enterprise
tickets last month" needs both: the support playbook explains the team names,
and the support database holds the tickets.

When the two disagree, prefer the database for counts and the document for
definitions. The demo data is synthetic and intentionally small.
