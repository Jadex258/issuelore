import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..", "..", "..");
const config = JSON.parse(readFileSync(join(root, "vercel.json"), "utf8")) as {
  installCommand?: string;
  buildCommand?: string;
  outputDirectory?: string;
  headers?: { source: string; headers: { key: string; value: string }[] }[];
  functions?: unknown;
  rewrites?: unknown;
};

function headers(): Record<string, string> {
  return Object.fromEntries(
    (config.headers?.[0]?.headers ?? []).map(({ key, value }) => [key, value]),
  );
}

describe("hosting configuration", () => {
  it("builds the static web app from the workspace root", () => {
    expect(config.installCommand).toContain("--frozen-lockfile");
    expect(config.buildCommand).toBe("pnpm --filter @issuelore/web build");
    expect(config.outputDirectory).toBe("packages/web/dist");
    expect(config.functions).toBeUndefined();
    expect(config.rewrites).toBeUndefined();
  });

  it("sets one catch-all header rule with the required policies", () => {
    expect(config.headers).toHaveLength(1);
    expect(config.headers?.[0]?.source).toBe("/(.*)");
    const values = headers();
    const csp = values["Content-Security-Policy"] ?? "";
    expect(csp).toContain("connect-src https://api.github.com");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("unsafe-inline");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toMatch(/connect-src[^;]*\*/);
    expect(values["Referrer-Policy"]).toBe("no-referrer");
    expect(values["X-Content-Type-Options"]).toBe("nosniff");
    expect(values["Permissions-Policy"]).not.toMatch(/=(\*|"\*")/);
    expect(values["Cross-Origin-Opener-Policy"]).toBe("same-origin");
  });

  it("mirrors the production meta policy and adds frame-ancestors", () => {
    const csp = headers()["Content-Security-Policy"] ?? "";
    for (const directive of [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src https://api.github.com",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      "upgrade-insecure-requests",
    ]) {
      expect(csp).toContain(directive);
    }
  });
});
