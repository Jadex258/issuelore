import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, type BrowserContext, type Page } from "@playwright/test";

export type FixtureEntry = {
  path: string;
  query?: Record<string, string>;
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  rawBody?: string;
};

export type Harness = {
  requests: { method: string; url: string; matched: boolean }[];
  violations: string[];
};

const ENGINE_FIXTURES = join(import.meta.dirname, "..", "..", "..", "engine", "test", "fixtures");

export function loadFixture(id: string): FixtureEntry[] {
  return JSON.parse(
    readFileSync(join(ENGINE_FIXTURES, id, "responses.json"), "utf8"),
  ) as FixtureEntry[];
}

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "X-GitHub-Api-Version, Accept, If-None-Match",
  "access-control-expose-headers":
    "etag, x-ratelimit-limit, x-ratelimit-remaining, x-ratelimit-used, x-ratelimit-reset, x-ratelimit-resource, retry-after",
  "access-control-max-age": "0",
};

function matches(entry: FixtureEntry, url: URL): boolean {
  if (entry.path !== url.pathname) return false;
  for (const [key, value] of Object.entries(entry.query ?? {})) {
    if (url.searchParams.get(key) !== value) return false;
  }
  return true;
}

export type RouteOptions = {
  baseURL: string;
  api: FixtureEntry[];
  delay?: (url: URL) => number;
  override?: (url: URL) => FixtureEntry | null | undefined;
};

/**
 * Allows same-origin static assets and api.github.com fixture responses only.
 * Every other request is blocked and recorded. Unexpected API requests fail.
 */
export async function installRoutes(
  context: BrowserContext,
  options: RouteOptions,
): Promise<Harness> {
  const harness: Harness = { requests: [], violations: [] };
  const logPath = process.env.ISSUELORE_REQUEST_LOG;
  const log = (line: string) => {
    if (logPath) appendFileSync(logPath, `${line}\n`);
  };
  let coreRemaining = 60;
  let searchRemaining = 10;

  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === options.baseURL) {
      await route.continue();
      return;
    }
    if (url.origin !== "https://api.github.com") {
      harness.violations.push(`blocked external request: ${request.url()}`);
      log(`BLOCKED ${request.method()} ${request.url()}`);
      await route.abort();
      return;
    }
    log(`${request.method()} ${request.url()}`);
    if (request.method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: CORS });
      return;
    }
    const delay = options.delay?.(url) ?? 0;
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));

    const override = options.override?.(url);
    const entry =
      override === undefined ? options.api.find((candidate) => matches(candidate, url)) : override;
    harness.requests.push({
      method: request.method(),
      url: url.toString(),
      matched: Boolean(entry),
    });
    if (!entry) {
      harness.violations.push(`unexpected API request: ${url.pathname}${url.search}`);
      await route.abort();
      return;
    }

    const isSearch = url.pathname.startsWith("/search/");
    if (isSearch) searchRemaining = Math.max(0, searchRemaining - 1);
    else coreRemaining = Math.max(0, coreRemaining - 1);

    try {
      await route.fulfill({
        status: entry.status ?? 200,
        headers: {
          ...CORS,
          "content-type":
            entry.rawBody === undefined ? "application/json" : "text/plain; charset=utf-8",
          "x-ratelimit-limit": isSearch ? "10" : "60",
          "x-ratelimit-resource": isSearch ? "search" : "core",
          "x-ratelimit-remaining": String(isSearch ? searchRemaining : coreRemaining),
          "x-ratelimit-reset": String(Date.parse("2026-12-21T13:00:00Z") / 1000),
          ...entry.headers,
        },
        body: entry.rawBody ?? JSON.stringify(entry.body ?? {}),
      });
    } catch {
      // The page aborted the request while the route was delayed.
    }
  });

  return harness;
}

export function screenshotPath(name: string): string {
  const directory =
    process.env.ISSUELORE_SCREENSHOT_DIR ?? join(process.cwd(), "test-results", "screenshots");
  mkdirSync(directory, { recursive: true });
  return join(directory, `${name}.png`);
}

export async function expectNoAxeViolations(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page }).analyze();
  const summary = results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    nodes: violation.nodes.length,
    targets: violation.nodes.map((node) => node.target.join(" ")),
  }));
  expect(summary, `${label}: ${JSON.stringify(summary)}`).toEqual([]);
}

export async function fillIssue(page: Page, value: string): Promise<void> {
  const input = page.getByLabel(/Public GitHub issue URL/);
  await input.fill(value);
  await page.getByRole("button", { name: "Investigate", exact: true }).click();
}
