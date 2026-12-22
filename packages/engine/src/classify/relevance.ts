import type { FileSummary, Relevance } from "../domain/types";

export type PathClass = "source" | "docs" | "tests" | "meta" | "other";

const DOC_EXTENSIONS = new Set([".md", ".mdx", ".rst", ".txt", ".adoc", ".asciidoc"]);
const TEST_DIRECTORIES = new Set([
  "test",
  "tests",
  "spec",
  "specs",
  "__tests__",
  "testdata",
  "e2e",
]);
const SOURCE_DIRECTORIES = new Set([
  "lib",
  "src",
  "app",
  "pkg",
  "internal",
  "cmd",
  "packages",
  "source",
  "include",
]);
const SOURCE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".kts",
  ".dart",
  ".rb",
  ".php",
  ".c",
  ".cc",
  ".cpp",
  ".h",
  ".hpp",
  ".cs",
  ".swift",
  ".scala",
  ".sh",
  ".sql",
  ".proto",
  ".ex",
  ".exs",
  ".hs",
  ".ml",
  ".clj",
  ".zig",
  ".lua",
  ".pl",
  ".r",
  ".vue",
  ".svelte",
]);
const META_BASENAMES = new Set([
  "changelog",
  "changelog.md",
  "license",
  "license.md",
  "authors",
  "codeowners",
  "contributors",
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "pubspec.yaml",
  "pubspec.lock",
  "pyproject.toml",
  "setup.py",
  "setup.cfg",
  "cargo.toml",
  "cargo.lock",
  "go.mod",
  "go.sum",
  "gemfile",
  "gemfile.lock",
  "composer.json",
  "composer.lock",
  "makefile",
]);

function basename(path: string): string {
  const parts = path.split("/");
  return (parts[parts.length - 1] ?? "").toLowerCase();
}

function extension(path: string): string {
  const name = basename(path);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot);
}

export function classifyPath(path: string): PathClass {
  const lower = path.toLowerCase();
  const segments = lower.split("/");
  const name = basename(lower);

  if (META_BASENAMES.has(name)) return "meta";
  if (segments.includes(".github")) return "meta";
  if (DOC_EXTENSIONS.has(extension(lower))) return "docs";
  if (segments.includes("docs") || segments.includes("documentation")) return "docs";
  if (segments.some((segment) => TEST_DIRECTORIES.has(segment))) return "tests";
  if (/(_test|\.test|\.spec)\.[^.]+$/.test(name)) return "tests";
  if (SOURCE_EXTENSIONS.has(extension(lower))) return "source";
  if (segments.some((segment) => SOURCE_DIRECTORIES.has(segment))) return "source";
  return "other";
}

export function summarizeFiles(files: readonly { filename: string }[]): FileSummary {
  const summary: FileSummary = {
    total: files.length,
    source: 0,
    docs: 0,
    tests: 0,
    meta: 0,
    other: 0,
  };
  for (const file of files) {
    summary[classifyPath(file.filename)]++;
  }
  return summary;
}

export type RelevanceResult = { relevance: Relevance; reason: string };

export function classifyRelevance(
  files: readonly { filename: string }[] | null,
  title: string,
): RelevanceResult {
  if (files === null || files.length === 0) {
    return { relevance: "uncertain", reason: "No readable file list. Relevance is not guessed." };
  }

  const summary = summarizeFiles(files);
  const counts = `${summary.source} source, ${summary.docs} documentation, ${summary.tests} test, ${summary.meta} meta, ${summary.other} other of ${summary.total} files`;
  const titleHint =
    /^\s*(docs|documentation|test|tests|chore)\b[:(]/i.exec(title)?.[1]?.toLowerCase() ?? null;

  if (summary.source > 0 && summary.docs > 0) {
    return { relevance: "mixed", reason: `Both source and documentation changed (${counts}).` };
  }
  if (summary.source > 0) {
    return { relevance: "implementation", reason: `Source files changed (${counts}).` };
  }
  if (summary.docs > 0) {
    const hint =
      titleHint === "docs" || titleHint === "documentation"
        ? ""
        : " The title does not say documentation; the files do.";
    return {
      relevance: "documentation",
      reason: `Documentation only, including any embedded code examples (${counts}).${hint}`,
    };
  }
  if (summary.tests > 0 && summary.meta === 0 && summary.other === 0) {
    return { relevance: "test_only", reason: `Only test files changed (${counts}).` };
  }
  if (summary.meta === summary.total) {
    return {
      relevance: "meta",
      reason: `Only metadata or repository configuration changed (${counts}).`,
    };
  }
  return { relevance: "uncertain", reason: `Files do not fall into a clear class (${counts}).` };
}
