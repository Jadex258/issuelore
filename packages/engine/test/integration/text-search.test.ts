import { describe, expect, it } from "vitest";

import { AbortError } from "../../src/errors";
import { MemoryResponseCache } from "../../src/github/cache";
import { BudgetLedger } from "../../src/github/rate-limit";
import { RestGithubClient } from "../../src/github/rest-client";
import { investigateIssue } from "../../src/investigate/orchestrator";
import { addTextSearch, canSearchText, textSearchQuery } from "../../src/investigate/text-search";
import { renderMarkdown } from "../../src/report/markdown";
import type { HttpRequest, HttpResponse, HttpTransport } from "../../src/http/transport";
import { FixtureTransport, loadFixtureEntries, makeEnvironment } from "../helpers/env";
import { json } from "../helpers/scripted";

const URL_508 = "https://github.com/Carapacik/swagger_parser/issues/508";
const URL_DRIFT = "https://github.com/simolus3/drift/issues/3912";

function searchItem(overrides: Record<string, unknown> = {}) {
  return {
    number: 9,
    title: "Related work",
    html_url: "https://github.com/Carapacik/swagger_parser/pull/9",
    repository_url: "https://api.github.com/repos/Carapacik/swagger_parser",
    pull_request: {},
    body: "See #508 and not #5080.",
    ...overrides,
  };
}

class CombinedTransport implements HttpTransport {
  readonly calls: HttpRequest[] = [];
  constructor(
    private readonly fixture: FixtureTransport,
    private readonly onText: (request: HttpRequest) => HttpResponse = (request) =>
      json(request, { total_count: 1, incomplete_results: false, items: [searchItem()] }),
  ) {}

  async send(request: HttpRequest, signal?: AbortSignal): Promise<HttpResponse> {
    this.calls.push(request);
    const query = new URL(request.url).searchParams.get("q") ?? "";
    if (query.includes('"#508"')) return this.onText(request);
    return this.fixture.send(request, signal);
  }

  textCalls(): number {
    return this.calls.filter((call) =>
      (new URL(call.url).searchParams.get("q") ?? "").includes('"#508"'),
    ).length;
  }
}

function setup() {
  const transport = new CombinedTransport(new FixtureTransport(loadFixtureEntries("swagger-508")));
  const env = makeEnvironment(transport);
  return { transport, env };
}

describe("isolated optional text search", () => {
  it("adds exactly one search request and preserves the rest of the report", async () => {
    const { transport, env } = setup();
    const report = await investigateIssue(URL_508, env.deps);
    expect(report.relatedPullRequests).toHaveLength(0);
    expect(canSearchText(report)).toBe(true);

    const before = transport.calls.length;
    const updated = await addTextSearch(report, { client: env.client, ledger: env.ledger });

    expect(transport.calls.length).toBe(before + 1);
    expect(transport.textCalls()).toBe(1);
    expect(updated.requests.core).toBe(report.requests.core);
    expect(updated.requests.search).toBe(report.requests.search + 1);
    expect(updated.issue).toEqual(report.issue);
    expect(updated.history).toEqual(report.history);
    expect(updated.resources).toEqual(report.resources);
    expect(updated.limitations).toEqual(report.limitations);
    expect(updated.relatedPullRequests).toHaveLength(1);
    expect(updated.relatedPullRequests[0]).toMatchObject({
      relationship: "textual",
      relevance: "uncertain",
      lifecycle: "unknown",
      files: null,
    });
    expect(updated.relatedPullRequests[0]?.evidence[0]?.refs[0]?.quote).toContain("#508");
    expect(updated.scope.textSearch).toEqual({ status: "matches", matches: 1 });
    expect(updated.scope.unsearchedWork.join(" ")).not.toContain("optional search is off");
  });

  it("costs zero requests when the search response is warm", async () => {
    const { transport, env } = setup();
    const report = await investigateIssue(URL_508, env.deps);
    await env.client.searchIssues(textSearchQuery(report.issue.ref), 30, 1);
    const before = transport.calls.length;
    const updated = await addTextSearch(report, { client: env.client, ledger: env.ledger });
    expect(transport.calls.length).toBe(before);
    expect(updated.requests.total).toBe(report.requests.total);
    expect(updated.requests.cacheHits).toBe(report.requests.cacheHits + 1);
    expect(updated.scope.textSearch).toEqual({ status: "matches", matches: 1 });
  });

  it("costs one search after the cache expires", async () => {
    const transport = new CombinedTransport(
      new FixtureTransport(loadFixtureEntries("swagger-508")),
    );
    let now = Date.parse("2026-12-21T12:00:00Z");
    const clock = { now: () => new Date(now) };
    const ledger = new BudgetLedger();
    const client = new RestGithubClient({
      transport,
      cache: new MemoryResponseCache(),
      ledger,
      clock,
      sleep: async () => {},
      ttlMs: 1000,
    });
    const report = await investigateIssue(URL_508, {
      client,
      ledger,
      clock,
      investigationId: "expiry",
    });
    await client.searchIssues(textSearchQuery(report.issue.ref), 30, 1);
    const before = transport.calls.length;
    now += 5000;
    const updated = await addTextSearch(report, { client, ledger });
    expect(transport.calls.length).toBe(before + 1);
    expect(updated.scope.textSearch).toEqual({ status: "matches", matches: 1 });
  });

  it("works from a restored plain report without duplicating its evidence", async () => {
    const { transport, env } = setup();
    const report = await investigateIssue(URL_508, env.deps);
    await env.client.searchIssues(textSearchQuery(report.issue.ref), 30, 1);
    const first = await addTextSearch(report, { client: env.client, ledger: env.ledger });
    const restored = JSON.parse(JSON.stringify(first)) as typeof first;
    restored.scope.textSearch = { status: "not_recorded", matches: 0 };
    const before = transport.calls.length;
    const second = await addTextSearch(restored, { client: env.client, ledger: env.ledger });
    expect(transport.calls.length).toBe(before);
    expect(second.relatedPullRequests).toHaveLength(1);
    expect(second.scope.textSearch).toEqual({ status: "matches", matches: 1 });
  });

  it("does not dispatch when the search quota is exhausted", async () => {
    const { transport, env } = setup();
    const report = await investigateIssue(URL_508, env.deps);
    env.ledger.noteRateLimit({
      resource: "search",
      limit: 10,
      remaining: 0,
      used: 10,
      resetAt: "2026-12-21T12:10:00Z",
      observedAt: "2026-12-21T12:00:00Z",
    });
    const before = transport.calls.length;
    const updated = await addTextSearch(report, { client: env.client, ledger: env.ledger });
    expect(transport.calls.length).toBe(before);
    expect(updated.scope.textSearch).toEqual({ status: "unavailable", matches: 0 });
    expect(updated.limitations.map((item) => item.code)).toContain("rate_limited");
  });

  it("rejects a pre-aborted request without dispatching", async () => {
    const { transport, env } = setup();
    const report = await investigateIssue(URL_508, env.deps);
    const before = transport.calls.length;
    const controller = new AbortController();
    controller.abort();
    await expect(
      addTextSearch(report, {
        client: env.client,
        ledger: env.ledger,
        signal: controller.signal,
      }),
    ).rejects.toBeInstanceOf(AbortError);
    expect(transport.calls.length).toBe(before);
  });

  it("is a no-op when the timeline already produced linked work", async () => {
    const env = makeEnvironment(new FixtureTransport(loadFixtureEntries("drift-3912")));
    const report = await investigateIssue(URL_DRIFT, env.deps);
    expect(report.relatedPullRequests.some((pr) => pr.relationship === "linked")).toBe(true);
    expect(canSearchText(report)).toBe(false);
    const same = await addTextSearch(report, { client: env.client, ledger: env.ledger });
    expect(same).toBe(report);
  });

  it("records a failed search with its real attempt count and a partial status", async () => {
    const transport = new CombinedTransport(
      new FixtureTransport(loadFixtureEntries("swagger-508")),
      (request) => json(request, { message: "boom" }, { status: 500 }),
    );
    const env = makeEnvironment(transport);
    const report = await investigateIssue(URL_508, env.deps);
    const updated = await addTextSearch(report, { client: env.client, ledger: env.ledger });
    expect(updated.scope.textSearch).toEqual({ status: "unavailable", matches: 0 });
    expect(updated.limitations.map((item) => item.code)).toContain("search_unavailable");
    expect(updated.requests.search).toBe(report.requests.search + 3);
    expect(updated.status).toBe("partial");
    expect(env.sleeps).toEqual([500, 1000]);
    expect(renderMarkdown(updated)).toMatch(/retries can use more/i);
  });

  it("lists repeated search items once", async () => {
    const transport = new CombinedTransport(
      new FixtureTransport(loadFixtureEntries("swagger-508")),
      (request) =>
        json(request, {
          total_count: 2,
          incomplete_results: false,
          items: [searchItem(), searchItem()],
        }),
    );
    const env = makeEnvironment(transport);
    const report = await investigateIssue(URL_508, env.deps);
    const updated = await addTextSearch(report, { client: env.client, ledger: env.ledger });
    expect(updated.relatedPullRequests).toHaveLength(1);
    expect(updated.scope.textSearch).toEqual({ status: "matches", matches: 1 });
  });

  it("discloses cache and retry costs instead of promising one request", async () => {
    const { env } = setup();
    const report = await investigateIssue(URL_508, env.deps);
    const markdown = renderMarkdown(report);
    expect(markdown).toMatch(/cached result uses no request/i);
    expect(markdown).toMatch(/retries can use more/i);
    expect(markdown).not.toMatch(/costs one search request/i);
  });
});
