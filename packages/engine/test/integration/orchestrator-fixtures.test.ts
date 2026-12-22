import { describe, expect, it } from "vitest";

import { MemoryResponseCache } from "../../src/github/cache";
import { BudgetLedger } from "../../src/github/rate-limit";
import { RestGithubClient } from "../../src/github/rest-client";
import { investigateIssue } from "../../src/investigate/orchestrator";
import { renderMarkdown } from "../../src/report/markdown";
import { FixtureTransport, loadFixtureEntries, makeEnvironment } from "../helpers/env";

function envFor(id: string) {
  return makeEnvironment(new FixtureTransport(loadFixtureEntries(id)));
}

describe("mandatory historical fixtures", () => {
  it("drift #3912: merged and closed PRs are separated and partial work needs review", async () => {
    const env = envFor("drift-3912");
    const report = await investigateIssue(
      "https://github.com/simolus3/drift/issues/3912",
      env.deps,
    );

    expect(report.status).toBe("complete");
    expect(report.issue.state).toBe("open");
    expect(report.issue.title).toBe("sqlparser: nested SELECT with alias rejected");
    expect(report.issue.labels).toEqual(["parser", "bug"]);
    expect(report.issue.createdAt).toBe("2025-09-14T00:00:00Z");
    expect(report.analysisTimestamp).toBe("2026-12-21T12:00:00.000Z");
    expect(report.relatedPullRequests).toHaveLength(5);

    const byNumber = new Map(report.relatedPullRequests.map((pr) => [pr.number, pr]));
    expect(byNumber.get(3940)).toMatchObject({ lifecycle: "merged", relevance: "implementation" });
    expect(byNumber.get(3943)).toMatchObject({ lifecycle: "merged", relevance: "documentation" });
    expect(byNumber.get(3946)).toMatchObject({ lifecycle: "merged", relevance: "implementation" });
    expect(byNumber.get(3926)).toMatchObject({
      lifecycle: "closed_unmerged",
      relevance: "implementation",
    });
    expect(byNumber.get(3949)).toMatchObject({
      lifecycle: "closed_unmerged",
      relevance: "implementation",
    });

    expect(report.partialSignals).toHaveLength(1);
    expect(report.partialSignals[0]?.message).toContain("Maintainers decide");
    expect(report.activity?.mergedPullRequestsLast90Days).toBe(42);
    expect(report.requests).toMatchObject({ total: 16, core: 15, search: 1 });
    expect(report.history.some((entry) => entry.kind === "comment")).toBe(true);
  });

  it("drift #3912: a second run in the same session makes zero network requests", async () => {
    const transport = new FixtureTransport(loadFixtureEntries("drift-3912"));
    const env = makeEnvironment(transport);
    await investigateIssue("https://github.com/simolus3/drift/issues/3912", env.deps);
    const callsAfterFirst = transport.calls.length;
    const second = await investigateIssue(
      "https://github.com/simolus3/drift/issues/3912",
      env.deps,
    );
    expect(transport.calls).toHaveLength(callsAfterFirst);
    expect(second.requests.total).toBe(0);
    expect(second.requests.cacheHits).toBeGreaterThan(0);
    expect((second as unknown as { dataOrigin?: string }).dataOrigin).toBe("cache");
    expect(
      (second.requests as unknown as { lastResponseAt?: string | null }).lastResponseAt,
    ).toBeNull();
    const markdown = renderMarkdown(second);
    expect(markdown).toContain("Report generated:");
    expect(markdown).toContain("Data source: cache");
    expect(markdown).not.toContain("Observed:");
  });

  it("re-reads after the cache expires and reflects changed upstream facts", async () => {
    const now = { t: Date.parse("2026-12-21T12:00:00Z") };
    const clock = { now: () => new Date(now.t) };
    const ledger = new BudgetLedger();
    const cache = new MemoryResponseCache();
    const entries = loadFixtureEntries("drift-3912");
    const transport = new FixtureTransport(entries);
    const client = new RestGithubClient({
      transport,
      cache,
      ledger,
      clock,
      sleep: async () => {},
      ttlMs: 1000,
    });
    const deps = { client, ledger, clock, investigationId: "expiry" };
    const url = "https://github.com/simolus3/drift/issues/3912";
    const first = await investigateIssue(url, deps);
    const callsAfterFirst = transport.calls.length;

    const detail = entries.find((entry) => entry.path === "/repos/simolus3/drift/pulls/3940");
    const detailBody = detail?.body as { title?: string } | undefined;
    if (detailBody) detailBody.title = "CHANGED UPSTREAM TITLE";

    now.t += 5000;
    const second = await investigateIssue(url, deps);
    expect(first.dataOrigin).toBe("network");
    expect(second.dataOrigin).toBe("network");
    expect(second.requests.total).toBeGreaterThan(0);
    expect(transport.calls.length).toBeGreaterThan(callsAfterFirst);
    expect(second.relatedPullRequests.find((pr) => pr.number === 3940)?.title).toBe(
      "CHANGED UPSTREAM TITLE",
    );
  });

  it("cached_network_image #1069: #1075 is documentation despite example code and a pubspec change", async () => {
    const env = envFor("fcn-1069");
    const report = await investigateIssue(
      "https://github.com/Baseflow/flutter_cached_network_image/issues/1069",
      env.deps,
    );
    expect(report.relatedPullRequests).toHaveLength(2);
    const docs = report.relatedPullRequests.find((pr) => pr.number === 1075);
    const impl = report.relatedPullRequests.find((pr) => pr.number === 1074);
    expect(docs?.relevance).toBe("documentation");
    expect(docs?.lifecycle).toBe("open");
    expect(impl?.relevance).toBe("implementation");
    expect(report.partialSignals).toHaveLength(0);
    expect(report.requests).toMatchObject({ core: 10, search: 1 });
  });

  it("swagger_parser #508: no related work is reported with a scope, not as unclaimed", async () => {
    const env = envFor("swagger-508");
    const report = await investigateIssue(
      "https://github.com/Carapacik/swagger_parser/issues/508",
      env.deps,
    );
    expect(report.relatedPullRequests).toHaveLength(0);
    expect(report.scope.timelineComplete).toBe(true);
    expect(report.status).toBe("complete");
    expect(report.activity?.mergedPullRequestsLast90Days).toBe(6);
    expect(report.requests).toMatchObject({ core: 5, search: 1 });
    const markdownEvidence = report.scope.unsearchedWork.join(" ");
    expect(markdownEvidence).toContain("never reference");
  });
});
