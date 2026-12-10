import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEMO_DOCUMENTS, renderDocument } from "../src/demo-documents.js";
import {
  createDocsStore,
  loadDocuments,
  parseDocument,
} from "../src/docs.js";
import { testEnvironment, type TestEnvironment } from "./helpers.js";

let environment: TestEnvironment | undefined;

afterEach(() => {
  environment?.cleanup();
  environment = undefined;
});

function writeDemoDocuments(): string {
  environment = testEnvironment();
  mkdirSync(environment.config.contentDir, { recursive: true });
  for (const document of DEMO_DOCUMENTS) {
    writeFileSync(
      join(environment.config.contentDir, `${document.slug}.md`),
      renderDocument(document),
    );
  }
  return environment.config.contentDir;
}

describe("document parsing", () => {
  it("parses frontmatter and keeps the Markdown body", () => {
    const document = parseDocument(
      "---\nslug: test-doc\ntitle: Test doc\ndescription: A fixture.\n---\n\n# Hello\n\nBody text.\n",
      "test.md",
    );
    expect(document).toEqual({
      slug: "test-doc",
      title: "Test doc",
      description: "A fixture.",
      body: "# Hello\n\nBody text.",
    });
  });

  it("rejects a missing frontmatter, bad slug and empty body", () => {
    expect(() => parseDocument("# no metadata", "raw.md")).toThrow(/frontmatter/);
    expect(() =>
      parseDocument("---\nslug: Bad Slug\ntitle: X\n---\n\nBody\n", "bad.md"),
    ).toThrow(/invalid slug/);
    expect(() =>
      parseDocument("---\nslug: ok\ntitle: X\n---\n\n   \n", "empty.md"),
    ).toThrow(/empty body/);
  });
});

describe("document store", () => {
  it("loads and lists every bundled document", () => {
    const contentDir = writeDemoDocuments();
    const documents = loadDocuments(contentDir);
    expect(documents).toHaveLength(4);
    expect(documents.map((document) => document.slug)).toEqual([
      "analytics-handbook",
      "data-handling",
      "support-playbook",
      "bridge-overview",
    ]);
  });

  it("reads a document by slug and returns null for an unknown slug", () => {
    const store = createDocsStore(loadDocuments(writeDemoDocuments()));
    const document = store.read("data-handling");
    expect(document?.title).toBe("Data handling and security");
    expect(document?.body).toContain("SQL guard");
    expect(store.read("does-not-exist")).toBeNull();
  });

  it("ranks title and body matches", () => {
    const store = createDocsStore(loadDocuments(writeDemoDocuments()));
    const results = store.search("satisfaction survey", 3);
    expect(results[0]?.slug).toBe("support-playbook");
    expect(results[0]?.excerpt.toLowerCase()).toContain("satisfaction");
    expect(results[0]?.score).toBeGreaterThan(results[1]?.score ?? 0);
  });

  it("ranks the commerce schema page for schema vocabulary", () => {
    const store = createDocsStore(loadDocuments(writeDemoDocuments()));
    expect(store.search("commerce order_items total_cents", 1)[0]?.slug).toBe(
      "analytics-handbook",
    );
  });

  it("returns no results for blank or unmatched queries and caps the limit", () => {
    const store = createDocsStore(loadDocuments(writeDemoDocuments()));
    expect(store.search("   ")).toEqual([]);
    expect(store.search("zzzznotthere")).toEqual([]);
    expect(store.search("the", 1)).toHaveLength(1);
  });

  it("fails clearly when the content directory is missing", () => {
    environment = testEnvironment();
    expect(() => loadDocuments(environment?.config.contentDir ?? "")).toThrow(
      /bridge seed/,
    );
  });
});
