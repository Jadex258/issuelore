import { describe, expect, it } from "vitest";

import { AbortError } from "../../src/errors";
import { MemoryResponseCache } from "../../src/github/cache";
import { BudgetLedger } from "../../src/github/rate-limit";
import { RestGithubClient, type Clock } from "../../src/github/rest-client";
import type { HttpRequest, HttpResponse, HttpTransport } from "../../src/http/transport";

const NOW = Date.parse("2026-12-21T12:00:00.000Z");

class ScriptedTransport implements HttpTransport {
  readonly calls: HttpRequest[] = [];
  private readonly handlers: Array<
    (request: HttpRequest, call: number) => HttpResponse | Promise<HttpResponse>
  >;

  constructor(
    handlers: Array<(request: HttpRequest, call: number) => HttpResponse | Promise<HttpResponse>>,
  ) {
    this.handlers = handlers;
  }

  async send(request: HttpRequest, signal?: AbortSignal): Promise<HttpResponse> {
    if (signal?.aborted) throw new Error("Aborted");
    this.calls.push(request);
    const handler = this.handlers[Math.min(this.calls.length - 1, this.handlers.length - 1)];
    if (!handler) throw new Error("No handler");
    return handler(request, this.calls.length - 1);
  }
}

function response(
  request: HttpRequest,
  options: { status?: number; body?: string; headers?: Record<string, string>; url?: string } = {},
): HttpResponse {
  return {
    status: options.status ?? 200,
    headers: {
      "content-type": "application/json",
      "x-ratelimit-limit": "60",
      "x-ratelimit-remaining": "50",
      "x-ratelimit-resource": "core",
      ...options.headers,
    },
    body: options.body ?? "{}",
    url: options.url ?? request.url,
  };
}

const repoBody = JSON.stringify({
  full_name: "o/r",
  html_url: "https://github.com/o/r",
  description: null,
  stargazers_count: 1,
  forks_count: 0,
  open_issues_count: 0,
  default_branch: "main",
  archived: false,
  has_issues: true,
  pushed_at: null,
  license: null,
  owner: { type: "User" },
});

function setup(
  transport: HttpTransport,
  options: { now?: { t: number }; maxRetries?: number } = {},
) {
  const now = options.now ?? { t: NOW };
  const clock: Clock = { now: () => new Date(now.t) };
  const ledger = new BudgetLedger();
  const cache = new MemoryResponseCache();
  const sleeps: number[] = [];
  const client = new RestGithubClient({
    transport,
    cache,
    ledger,
    clock,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    maxRetries: options.maxRetries ?? 2,
    baseDelayMs: 500,
    ttlMs: 1000,
  });
  return { client, ledger, cache, clock, now, sleeps };
}

const ref = { owner: "o", repo: "r", number: 1 };

describe("REST client", () => {
  it("sends documented headers and no credentials", async () => {
    const transport = new ScriptedTransport([(request) => response(request, { body: repoBody })]);
    const { client } = setup(transport);
    const result = await client.getRepository(ref);
    expect(result.ok).toBe(true);
    const headers = transport.calls[0]?.headers;
    expect(headers?.Accept).toBe("application/vnd.github+json");
    expect(headers?.["X-GitHub-Api-Version"]).toBe("2026-03-10");
    expect(headers?.Authorization).toBeUndefined();
  });

  it("serves repeats from cache without a request", async () => {
    const transport = new ScriptedTransport([(request) => response(request, { body: repoBody })]);
    const { client, ledger } = setup(transport);
    await client.getRepository(ref);
    const second = await client.getRepository(ref);
    expect(transport.calls).toHaveLength(1);
    expect(second.ok && second.cached).toBe(true);
    expect(ledger.summary().cacheHits).toBe(1);
  });

  it("revalidates with If-None-Match and reuses the body on 304", async () => {
    const transport = new ScriptedTransport([
      (request) => response(request, { body: repoBody, headers: { etag: 'W/"abc"' } }),
      (request) => response(request, { status: 304, headers: { etag: 'W/"abc"' } }),
    ]);
    const now = { t: NOW };
    const { client, ledger } = setup(transport, { now });
    await client.getRepository(ref);
    now.t += 5000;
    const second = await client.getRepository(ref);
    expect(second.ok && second.cached).toBe(true);
    expect(transport.calls[1]?.headers["If-None-Match"]).toBe('W/"abc"');
    expect(transport.calls).toHaveLength(2);
    const summary = ledger.summary() as unknown as Record<string, unknown>;
    expect(summary.successful).toBe(1);
    expect(summary.notModified).toBe(1);
    expect(summary.lastResponseAt).not.toBeNull();
  });

  it("retries server errors with backoff", async () => {
    const transport = new ScriptedTransport([
      (request) => response(request, { status: 500 }),
      (request) => response(request, { status: 500 }),
      (request) => response(request, { body: repoBody }),
    ]);
    const { client, sleeps, ledger } = setup(transport);
    const result = await client.getRepository(ref);
    expect(result.ok).toBe(true);
    expect(transport.calls).toHaveLength(3);
    expect(sleeps).toEqual([500, 1000]);
    expect(ledger.summary().retries).toBe(2);
  });

  it("gives up after the retry budget", async () => {
    const transport = new ScriptedTransport([(request) => response(request, { status: 503 })]);
    const { client, ledger } = setup(transport);
    const result = await client.getRepository(ref);
    expect(result.ok ? null : result.error.code).toBe("upstream_error");
    expect(transport.calls).toHaveLength(3);
    const summary = ledger.summary() as unknown as Record<string, unknown>;
    expect(summary.failed).toBe(3);
    expect(summary.successful).toBe(0);
  });

  it("reports a primary rate limit without blind retries", async () => {
    const transport = new ScriptedTransport([
      (request) =>
        response(request, {
          status: 403,
          body: JSON.stringify({ message: "API rate limit exceeded" }),
          headers: {
            "x-ratelimit-remaining": "0",
            "x-ratelimit-reset": String(Date.parse("2026-12-21T12:00:00Z") / 1000),
          },
        }),
    ]);
    const { client, sleeps } = setup(transport);
    const result = await client.getRepository(ref);
    expect(result.ok ? null : result.error.code).toBe("rate_limited");
    expect(result.rateLimit?.resetAt).toBe("2026-12-21T12:00:00.000Z");
    expect(transport.calls).toHaveLength(1);
    expect(sleeps).toEqual([]);
  });

  it("waits once for a short retry-after and not for a long one", async () => {
    const short = new ScriptedTransport([
      (request) => response(request, { status: 429, headers: { "retry-after": "30" } }),
      (request) => response(request, { body: repoBody }),
    ]);
    const shortEnv = setup(short);
    expect((await shortEnv.client.getRepository(ref)).ok).toBe(true);
    expect(shortEnv.sleeps).toEqual([30000]);

    const long = new ScriptedTransport([
      (request) => response(request, { status: 429, headers: { "retry-after": "120" } }),
    ]);
    const longEnv = setup(long);
    expect((await longEnv.client.getRepository(ref)).ok).toBe(false);
    expect(longEnv.sleeps).toEqual([]);
    expect(long.calls).toHaveLength(1);
  });

  it("follows a same-origin redirect and refuses an off-origin one", async () => {
    const good = new ScriptedTransport([
      (request) => response(request, { status: 301, headers: { location: "/repos/o/r2" } }),
      (request) => response(request, { body: repoBody }),
    ]);
    const goodEnv = setup(good);
    expect((await goodEnv.client.getRepository(ref)).ok).toBe(true);
    expect(good.calls).toHaveLength(2);
    expect(goodEnv.ledger.summary().redirects).toBe(1);

    const bad = new ScriptedTransport([
      (request) =>
        response(request, { status: 301, headers: { location: "https://evil.example/repos/o/r" } }),
    ]);
    const badEnv = setup(bad);
    const result = await badEnv.client.getRepository(ref);
    expect(result.ok ? null : result.error.code).toBe("redirect_rejected");
    expect(bad.calls).toHaveLength(1);
  });

  it("rejects a final URL outside the API origin", async () => {
    const transport = new ScriptedTransport([
      (request) => response(request, { body: repoBody, url: "https://evil.example/repos/o/r" }),
    ]);
    const { client } = setup(transport);
    const result = await client.getRepository(ref);
    expect(result.ok ? null : result.error.code).toBe("redirect_rejected");
  });

  it("maps malformed JSON and malformed shapes", async () => {
    const badJson = new ScriptedTransport([(request) => response(request, { body: "{not json" })]);
    expect((await setup(badJson).client.getRepository(ref)).ok ? null : "error").toBe("error");

    const badShape = new ScriptedTransport([
      (request) => response(request, { body: JSON.stringify({ full_name: 1 }) }),
    ]);
    const result = await setup(badShape).client.getRepository(ref);
    expect(result.ok ? null : result.error.code).toBe("malformed_response");
  });

  it("maps issue 404 distinctly", async () => {
    const transport = new ScriptedTransport([(request) => response(request, { status: 404 })]);
    const { client } = setup(transport);
    const result = await client.getIssue(ref);
    expect(result.ok ? null : result.error.code).toBe("issue_not_found");
  });

  it("does not request after the remaining quota is zero", async () => {
    const transport = new ScriptedTransport([
      (request) => response(request, { body: repoBody, headers: { "x-ratelimit-remaining": "0" } }),
    ]);
    const { client } = setup(transport);
    await client.getRepository(ref);
    const second = await client.getIssue(ref);
    expect(transport.calls).toHaveLength(1);
    expect(second.ok ? null : second.error.code).toBe("rate_limited");
  });

  it("throws on a pre-aborted signal and on an abort during transport", async () => {
    const transport = new ScriptedTransport([(request) => response(request, { body: repoBody })]);
    const { client } = setup(transport);
    const controller = new AbortController();
    controller.abort();
    await expect(client.getRepository(ref, controller.signal)).rejects.toBeInstanceOf(AbortError);

    const controller2 = new AbortController();
    const aborting = new ScriptedTransport([
      async () => {
        controller2.abort();
        throw new Error("Aborted");
      },
    ]);
    const env2 = setup(aborting);
    await expect(env2.client.getRepository(ref, controller2.signal)).rejects.toBeInstanceOf(
      AbortError,
    );
  });

  it("maps gone, legal, forbidden and validation errors", async () => {
    for (const [status, code] of [
      [410, "resource_unavailable"],
      [451, "unavailable_legal"],
      [403, "forbidden"],
      [422, "malformed_response"],
    ] as const) {
      const transport = new ScriptedTransport([(request) => response(request, { status })]);
      const result = await setup(transport).client.getRepository(ref);
      expect(result.ok ? null : result.error.code, String(status)).toBe(code);
    }
  });

  it("counts search requests in the search resource", async () => {
    const transport = new ScriptedTransport([
      (request) =>
        response(request, {
          body: JSON.stringify({ total_count: 1, incomplete_results: false, items: [] }),
          headers: { "x-ratelimit-resource": "search", "x-ratelimit-limit": "10" },
        }),
    ]);
    const { client, ledger } = setup(transport);
    await client.searchIssues("repo:o/r type:pr", 1, 1);
    expect(ledger.summary().search).toBe(1);
    expect(ledger.summary().core).toBe(0);
  });
});
