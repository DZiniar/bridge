import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface Document {
  slug: string;
  title: string;
  description: string;
  body: string;
}

export interface DocumentSummary {
  slug: string;
  title: string;
  description: string;
}

export interface SearchResult extends DocumentSummary {
  excerpt: string;
  score: number;
}

export interface DocsStore {
  list(): DocumentSummary[];
  read(slug: string): Document | null;
  search(query: string, limit?: number): SearchResult[];
}

interface Frontmatter {
  slug: string;
  title: string;
  description: string;
}

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function parseFrontmatter(raw: string, source: string): {
  meta: Frontmatter;
  body: string;
} {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw);
  if (!match) {
    throw new Error(`Document ${source} is missing YAML frontmatter`);
  }

  const header = match[1] ?? "";
  const values = new Map<string, string>();
  for (const line of header.split(/\r?\n/)) {
    const separator = line.indexOf(":");
    if (separator === -1) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (key) values.set(key, value);
  }

  const slug = values.get("slug") ?? "";
  const title = values.get("title") ?? "";
  const body = raw.slice(match[0].length).trim();

  if (!SLUG_PATTERN.test(slug)) {
    throw new Error(`Document ${source} has an invalid slug: "${slug}"`);
  }
  if (!title) {
    throw new Error(`Document ${source} is missing a title`);
  }
  if (!body) {
    throw new Error(`Document ${source} has an empty body`);
  }

  const description =
    values.get("description") ?? firstLine(body).replace(/^#+\s*/, "");

  return { meta: { slug, title, description }, body };
}

function firstLine(body: string): string {
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith("#") && !trimmed.startsWith("---")) {
      return trimmed;
    }
  }
  return body.split(/\r?\n/, 1)[0]?.trim() ?? "";
}

export function parseDocument(raw: string, source = "<inline>"): Document {
  const { meta, body } = parseFrontmatter(raw, source);
  return { ...meta, body };
}

export function loadDocuments(contentDir: string): Document[] {
  if (!existsSync(contentDir)) {
    throw new Error(
      `Document directory not found: ${contentDir}. Run "bridge seed" to create the demo content.`,
    );
  }

  const names = readdirSync(contentDir)
    .filter((name) => name.endsWith(".md"))
    .sort();

  if (names.length === 0) {
    throw new Error(
      `Document directory ${contentDir} has no Markdown files. Run "bridge seed".`,
    );
  }

  const documents: Document[] = [];
  const seen = new Set<string>();

  for (const name of names) {
    const document = parseDocument(
      readFileSync(join(contentDir, name), "utf8"),
      name,
    );
    if (seen.has(document.slug)) {
      throw new Error(`Duplicate document slug: ${document.slug}`);
    }
    seen.add(document.slug);
    documents.push(document);
  }

  return documents;
}

function countOccurrences(haystack: string, needle: string, cap = 5): number {
  let count = 0;
  let index = 0;
  while (count < cap) {
    const found = haystack.indexOf(needle, index);
    if (found === -1) break;
    count += 1;
    index = found + needle.length;
  }
  return count;
}

function tokenize(query: string): string[] {
  const all = query
    .toLowerCase()
    .match(/[a-z0-9]+/g)
    ?.filter((token) => token.length > 1);
  return [...new Set(all ?? [])];
}

function excerptAround(body: string, terms: string[], phrase: string): string {
  const lower = body.toLowerCase();
  let index = phrase.length > 2 ? lower.indexOf(phrase) : -1;
  if (index === -1) {
    for (const term of terms) {
      const found = lower.indexOf(term);
      if (found !== -1 && (index === -1 || found < index)) index = found;
    }
  }
  if (index === -1) index = 0;

  let start = Math.max(0, index - 90);
  let end = Math.min(body.length, index + 150);

  if (start > 0) {
    const space = body.indexOf(" ", start);
    if (space !== -1 && space < index) start = space + 1;
  }
  if (end < body.length) {
    const space = body.lastIndexOf(" ", end);
    if (space > index) end = space;
  }

  const text = body
    .slice(start, end)
    .replace(/\s+/g, " ")
    .trim();

  return `${start > 0 ? "…" : ""}${text}${end < body.length ? "…" : ""}`;
}

function searchDocuments(
  documents: readonly Document[],
  query: string,
  limit = 5,
): SearchResult[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];

  const terms = tokenize(normalized);
  const phrase = normalized.replace(/\s+/g, " ");
  const max = Math.min(Math.max(Math.trunc(limit), 1), 20);

  const scored = documents.flatMap((document): SearchResult[] => {
    const title = document.title.toLowerCase();
    const description = document.description.toLowerCase();
    const body = document.body.toLowerCase();

    let score = 0;
    if (title.includes(phrase)) score += 12;
    if (description.includes(phrase)) score += 6;
    if (body.includes(phrase)) score += 3;

    for (const term of terms) {
      score += countOccurrences(title, term) * 5;
      score += countOccurrences(description, term) * 2;
      score += countOccurrences(body, term);
    }

    if (score === 0) return [];

    return [
      {
        slug: document.slug,
        title: document.title,
        description: document.description,
        excerpt: excerptAround(document.body, terms, phrase),
        score,
      },
    ];
  });

  scored.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  return scored.slice(0, max);
}

export function createDocsStore(documents: readonly Document[]): DocsStore {
  const bySlug = new Map(documents.map((doc) => [doc.slug, doc]));

  return {
    list: () =>
      documents.map(({ slug, title, description }) => ({
        slug,
        title,
        description,
      })),
    read: (slug) => bySlug.get(slug) ?? null,
    search: (query, limit) => searchDocuments(documents, query, limit),
  };
}

export function openDocsStore(contentDir: string): DocsStore {
  return createDocsStore(loadDocuments(contentDir));
}
