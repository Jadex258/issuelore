import { readFileSync } from "node:fs";
import { join } from "node:path";

import { BudgetLedger } from "../../src/github/rate-limit";
import { MemoryResponseCache } from "../../src/github/cache";
import { RestGithubClient, type Clock } from "../../src/github/rest-client";
import type { InvestigationDeps } from "../../src/investigate/orchestrator";
import type { HttpRequest, HttpResponse, HttpTransport, Sleep } from "../../src/http/transport";

export const FIXTURE_ROOT = join(import.meta.dirname, "..", "fixtures");
export const FIXED_NOW = "2026-12-21T12:00:00.000Z";

export function fixedClock(iso = FIXED_NOW): Clock {
  return { now: () => new Date(iso) };
}

export type FixtureEntry = {
  path: string;
  query?: Record<string, string>;
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  rawBody?: string;
};

export function loadFixtureEntries(id: string): FixtureEntry[] {
  return JSON.parse(
    readFileSync(join(FIXTURE_ROOT, id, "responses.json"), "utf8"),
  ) as FixtureEntry[];
}

function matches(entry: FixtureEntry, url: URL): boolean {
  if (entry.path !== url.pathname) return false;
  for (const [key, value] of Object.entries(entry.query ?? {})) {
    if (url.searchParams.get(key) !== value) return false;
  }
  return true;
}

export class FixtureTransport implements HttpTransport {
  readonly calls: HttpRequest[] = [];

  constructor(private readonly entries: FixtureEntry[]) {}

  async send(request: HttpRequest, signal?: AbortSignal): Promise<HttpResponse> {
    if (signal?.aborted) throw new Error("Aborted");
    this.calls.push(request);
    const url = new URL(request.url);
    const entry = this.entries.find((candidate) => matches(candidate, url));
    if (!entry) {
      throw new Error(`Unexpected network request: ${request.method} ${url.pathname}${url.search}`);
    }
    const isSearch = url.pathname.startsWith("/search/");
    const body = entry.rawBody !== undefined ? entry.rawBody : JSON.stringify(entry.body ?? {});
    const headers: Record<string, string> = {
      "content-type":
        entry.rawBody !== undefined ? "text/plain; charset=utf-8" : "application/json",
      "x-ratelimit-limit": isSearch ? "10" : "60",
      "x-ratelimit-resource": isSearch ? "search" : "core",
      "x-ratelimit-remaining": String(Math.max(0, 59 - this.calls.length)),
      "x-ratelimit-reset": String(Date.parse("2026-12-21T12:00:00Z") / 1000),
      ...entry.headers,
    };
    return { status: entry.status ?? 200, headers, body, url: request.url };
  }
}

export type TestEnvironment = {
  client: RestGithubClient;
  ledger: BudgetLedger;
  cache: MemoryResponseCache;
  clock: Clock;
  sleeps: number[];
  sleep: Sleep;
  deps: InvestigationDeps;
};

export function makeEnvironment(
  transport: HttpTransport,
  overrides: Partial<InvestigationDeps> = {},
): TestEnvironment {
  const ledger = new BudgetLedger();
  const cache = new MemoryResponseCache();
  const clock = fixedClock();
  const sleeps: number[] = [];
  const sleep: Sleep = async (milliseconds) => {
    sleeps.push(milliseconds);
  };
  const client = new RestGithubClient({ transport, cache, ledger, clock, sleep, baseDelayMs: 500 });
  const deps: InvestigationDeps = {
    client,
    ledger,
    clock,
    investigationId: "test-investigation",
    ...overrides,
  };
  return { client, ledger, cache, clock, sleeps, sleep, deps };
}
