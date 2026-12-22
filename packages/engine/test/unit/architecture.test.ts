import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ENGINE_SRC = join(import.meta.dirname, "..", "..", "src");
const WEB_SRC = join(import.meta.dirname, "..", "..", "..", "web", "src");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : path.endsWith(".ts") ? [path] : [];
  });
}

describe("architecture guards", () => {
  it("keeps the engine free of React, browser globals and direct fetch", () => {
    const files = walk(ENGINE_SRC);
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/from\s+["']react/);
      expect(text, file).not.toMatch(/\bfetch\s*\(/);
      expect(text, file).not.toMatch(/\bwindow\./);
      expect(text, file).not.toMatch(/\bdocument\./);
      expect(text, file).not.toMatch(/\blocalStorage\b/);
      expect(text, file).not.toMatch(/\bnavigator\./);
      expect(text, file).not.toMatch(/process\.env/);
    }
  });

  it("declares zero runtime dependencies for the engine", () => {
    const pkg = JSON.parse(readFileSync(join(ENGINE_SRC, "..", "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
    expect(Object.keys(pkg.dependencies ?? {})).toHaveLength(0);
    expect(Object.keys(pkg.peerDependencies ?? {})).toHaveLength(0);
  });

  it("keeps browser fetch isolated in the adapter and never renders raw HTML", () => {
    const files = walk(WEB_SRC).concat(
      readdirSync(WEB_SRC, { recursive: true })
        .map(String)
        .filter((name) => name.endsWith(".tsx"))
        .map((name) => join(WEB_SRC, name)),
    );
    const unique = [...new Set(files)];
    for (const file of unique) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toContain("dangerouslySetInnerHTML");
      if (!file.endsWith("browser-transport.ts")) {
        expect(text, file).not.toMatch(/\bfetch\s*\(/);
      }
    }
  });
});
