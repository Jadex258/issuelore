import { describe, expect, it } from "vitest";

import type { RelatedPullRequest, RequestCounts } from "../../src/domain/types";
import { buildReport, type ReportInput } from "../../src/report/build";
import { deriveDataOrigin } from "../../src/report/provenance";
import { renderMarkdown } from "../../src/report/markdown";
import { safeExternalUrl } from "../../src/report/safe-link";

function pr(number: number, overrides: Partial<RelatedPullRequest> = {}): RelatedPullRequest {
  return {
    identity: `o/r#${number}`,
    repo: { owner: "o", repo: "r" },
    number,
    title: `PR ${number}`,
    author: "u",
    url: `https://github.com/o/r/pull/${number}`,
    lifecycle: "merged",
    lifecycleReason: "merged",
    relationship: "linked",
    relevance: "implementation",
    relevanceReason: "source",
    createdAt: "2026-01-01T00:00:00Z",
    mergedAt: "2026-01-02T00:00:00Z",
    closedAt: null,
    draft: false,
    files: { total: 1, source: 1, docs: 0, tests: 0, meta: 0, other: 0 },
    filesTruncated: false,
    evidence: [
      {
        claim: "Cross-referenced.",
        tier: "E1",
        refs: [{ kind: "html", url: `https://github.com/o/r/pull/${number}` }],
      },
    ],
    confidence: "likely",
    ...overrides,
  };
}

function input(overrides: Partial<ReportInput> = {}): ReportInput {
  return {
    engineVersion: "0.1.0",
    investigationId: "inv-1",
    analysisTimestamp: "2026-12-21T12:00:00.000Z",
    subjectKind: "issue",
    input: {
      original: "https://github.com/o/r/issues/1",
      canonical: "https://github.com/o/r/issues/1",
      ref: { owner: "o", repo: "r", number: 1 },
    },
    status: "complete",
    dataOrigin: "network",
    issue: {
      ref: { owner: "o", repo: "r", number: 1 },
      title: "t",
      state: "open",
      stateReason: null,
      labels: [],
      author: "u",
      authorAssociation: "NONE",
      createdAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-02T00:00:00Z",
      closedAt: null,
      comments: 0,
      htmlUrl: "https://github.com/o/r/issues/1",
      locked: false,
      isPullRequest: false,
      mentionedIssues: [],
    },
    repository: {
      ref: { owner: "o", repo: "r" },
      fullName: "o/r",
      htmlUrl: "https://github.com/o/r",
      description: null,
      stars: 1,
      forks: 0,
      openIssues: 1,
      defaultBranch: "main",
      archived: false,
      hasIssues: true,
      pushedAt: null,
      license: null,
      ownerType: null,
    },
    relatedPullRequests: [],
    partialSignals: [],
    history: [],
    resources: {
      contributing: null,
      pullRequestTemplate: null,
      documentedCommands: [],
      status: {
        communityProfile: "found",
        contributing: "not_found",
        pullRequestTemplate: "not_found",
      },
    },
    activity: {
      mergedPullRequestsLast90Days: 2,
      windowStart: "2026-09-22",
      incomplete: false,
      unavailableReason: null,
    },
    scope: {
      timelineEventsRead: 10,
      timelinePagesRead: 1,
      timelineTruncated: false,
      timelineComplete: true,
      enrichedPullRequests: 0,
      enrichmentLimit: 8,
      unsearchedWork: ["unlinked work"],
      textSearch: { status: "not_requested", matches: 0 },
    },
    limitations: [],
    rateLimit: [],
    requests: {
      total: 5,
      core: 4,
      search: 1,
      byPurpose: { repo: 1 },
      retries: 0,
      redirects: 0,
      conditional: 0,
      cacheHits: 0,
      successful: 5,
      notModified: 0,
      failed: 0,
      lastResponseAt: null,
    },
    ...overrides,
  };
}

describe("safe external links", () => {
  it("allows only https on documented GitHub hosts", () => {
    expect(safeExternalUrl("https://github.com/o/r")).toBe("https://github.com/o/r");
    expect(safeExternalUrl("http://github.com/o/r")).toBeNull();
    expect(safeExternalUrl("https://evil.example/o/r")).toBeNull();
    expect(safeExternalUrl("javascript:alert(1)")).toBeNull();
    expect(safeExternalUrl("https://user:pass@github.com/o/r")).toBeNull();
    expect(safeExternalUrl("not a url")).toBeNull();
    expect(safeExternalUrl(null)).toBeNull();
  });
});

describe("data origin", () => {
  const counts = (overrides: Partial<RequestCounts>): RequestCounts => ({
    total: 0,
    core: 0,
    search: 0,
    byPurpose: {},
    retries: 0,
    redirects: 0,
    conditional: 0,
    cacheHits: 0,
    successful: 0,
    notModified: 0,
    failed: 0,
    lastResponseAt: null,
    ...overrides,
  });

  it("distinguishes cache-only, network and mixed runs", () => {
    expect(deriveDataOrigin(counts({ cacheHits: 3 }))).toBe("cache");
    expect(deriveDataOrigin(counts({ total: 2, core: 2, successful: 2 }))).toBe("network");
    expect(deriveDataOrigin(counts({ total: 2, core: 1, search: 1, cacheHits: 1 }))).toBe("mixed");
    expect(deriveDataOrigin(counts({}))).toBe("unknown");
  });
});

describe("report building", () => {
  it("sorts related pull requests by lifecycle priority", () => {
    const report = buildReport(
      input({
        relatedPullRequests: [
          pr(1, { lifecycle: "closed_unmerged" }),
          pr(2, { lifecycle: "open" }),
          pr(3, { lifecycle: "merged" }),
        ],
      }),
    );
    expect(report.relatedPullRequests.map((item) => item.number)).toEqual([3, 2, 1]);
  });

  it("drops a PR with an unsafe URL instead of substituting a canonical one", () => {
    const report = buildReport(
      input({
        relatedPullRequests: [
          pr(7, {
            url: "javascript:alert(1)",
            evidence: [
              { claim: "bad", tier: "E1", refs: [{ kind: "html", url: "javascript:alert(1)" }] },
            ],
          }),
        ],
      }),
    );
    expect(report.relatedPullRequests).toHaveLength(0);
    expect(renderMarkdown(report)).not.toContain("javascript:");
  });

  it("drops a related PR with no evidence and records an explicit unknown reason", () => {
    const report = buildReport(input({ relatedPullRequests: [pr(1, { evidence: [] })] }));
    expect(report.relatedPullRequests).toHaveLength(0);
    expect(report.limitations).toContainEqual(
      expect.objectContaining({ code: "resource_unavailable", scope: "related" }),
    );
    const markdown = renderMarkdown(report);
    expect(markdown).toMatch(/unknown/i);
    expect(markdown).not.toContain("pull/1");
  });

  it("rejects unusable evidence references instead of substituting the PR URL", () => {
    const report = buildReport(
      input({
        relatedPullRequests: [
          pr(1, {
            evidence: [
              { claim: "seen", tier: "E1", refs: [{ kind: "html", url: "javascript:alert(1)" }] },
            ],
          }),
        ],
      }),
    );
    expect(report.relatedPullRequests).toHaveLength(0);
    const markdown = renderMarkdown(report);
    expect(markdown).not.toContain("javascript:");
    expect(markdown).not.toContain("pull/1");
  });

  it("keeps only real references when evidence is mixed", () => {
    const report = buildReport(
      input({
        relatedPullRequests: [
          pr(1, {
            evidence: [
              { claim: "bad", tier: "E1", refs: [{ kind: "html", url: "javascript:alert(1)" }] },
              {
                claim: "good",
                tier: "E1",
                refs: [{ kind: "html", url: "https://github.com/o/r/pull/1" }],
              },
            ],
          }),
        ],
      }),
    );
    expect(report.relatedPullRequests).toHaveLength(1);
    expect(report.relatedPullRequests[0]?.evidence).toHaveLength(1);
    expect(report.relatedPullRequests[0]?.evidence[0]?.claim).toBe("good");
  });

  it("preserves valid evidence and invents no quote or file count", () => {
    const report = buildReport(input({ relatedPullRequests: [pr(1, { files: null })] }));
    expect(report.relatedPullRequests[0]?.evidence).toHaveLength(1);
    expect(report.relatedPullRequests[0]?.evidence[0]?.refs[0]?.quote).toBeUndefined();
    expect(report.relatedPullRequests[0]?.files).toBeNull();
  });

  it("keeps a textual-only PR textual and uncertain with no derived partial signal", () => {
    const report = buildReport(
      input({
        relatedPullRequests: [
          pr(9, {
            relationship: "textual",
            lifecycle: "unknown",
            relevance: "uncertain",
            files: null,
            mergedAt: null,
            evidence: [
              {
                claim: "Found by text search",
                tier: "E3",
                refs: [
                  {
                    kind: "quote",
                    url: "https://github.com/o/r/pull/9",
                    quote: "See #1",
                  },
                ],
              },
            ],
          }),
        ],
      }),
    );
    expect(report.relatedPullRequests[0]).toMatchObject({
      relationship: "textual",
      lifecycle: "unknown",
      relevance: "uncertain",
    });
    expect(report.partialSignals).toHaveLength(0);
    expect(renderMarkdown(report)).toContain("Found by text search, not linked");
  });

  it("drops unsafe history links", () => {
    const report = buildReport(
      input({
        history: [
          {
            at: "2026-01-01T00:00:00Z",
            kind: "comment",
            summary: "x",
            actor: "a",
            url: "javascript:alert(1)",
          },
        ],
      }),
    );
    expect(report.history[0]?.url).toBeNull();
  });
});

describe("attempt visibility without a score", () => {
  it("keeps closed unmerged attempts visible without counting them as active competing work", () => {
    const report = buildReport(
      input({
        relatedPullRequests: [
          pr(1, { lifecycle: "closed_unmerged" }),
          pr(2, { lifecycle: "closed_unmerged", relevance: "documentation" }),
        ],
      }),
    );
    const active = report.relatedPullRequests.filter(
      (item) =>
        (item.lifecycle === "open" || item.lifecycle === "draft" || item.lifecycle === "merged") &&
        (item.relevance === "implementation" || item.relevance === "mixed"),
    );
    expect(active).toHaveLength(0);
    expect(report.relatedPullRequests).toHaveLength(2);
    const markdown = renderMarkdown(report);
    expect(markdown).toContain("#1");
    expect(markdown).toContain("#2");
    expect(markdown).toMatch(/Closed unmerged|closed_unmerged/);
    expect(markdown).not.toContain("Issue resolved");
  });

  it("groups a mixed set of open, merged, draft and unknown states without a score", () => {
    const report = buildReport(
      input({
        relatedPullRequests: [
          pr(1, { lifecycle: "open" }),
          pr(2, { lifecycle: "merged" }),
          pr(3, { lifecycle: "draft" }),
          pr(4, { lifecycle: "unknown", relevance: "uncertain" }),
          pr(5, { lifecycle: "closed_unmerged" }),
        ],
      }),
    );
    const active = report.relatedPullRequests
      .filter(
        (item) =>
          (item.lifecycle === "open" ||
            item.lifecycle === "draft" ||
            item.lifecycle === "merged") &&
          (item.relevance === "implementation" || item.relevance === "mixed"),
      )
      .map((item) => item.number);
    expect(active).toEqual([2, 1, 3]);
    expect(report.relatedPullRequests.map((item) => item.lifecycle)).toEqual([
      "merged",
      "open",
      "draft",
      "closed_unmerged",
      "unknown",
    ]);
  });
});

describe("markdown export", () => {
  it("uses a human lifecycle label in Markdown while JSON keeps the raw value", () => {
    const report = buildReport(
      input({
        relatedPullRequests: [
          pr(1, { lifecycle: "unknown", lifecycleReason: "merge field missing" }),
        ],
      }),
    );
    expect(report.relatedPullRequests[0]?.lifecycle).toBe("unknown");
    expect(renderMarkdown(report)).toContain("Lifecycle: Unknown");
  });

  it("includes disclosures, limitations, timestamp and evidence links", () => {
    const report = buildReport(
      input({
        relatedPullRequests: [pr(1)],
        limitations: [{ code: "timeline_truncated", message: "capped", scope: "timeline" }],
      }),
    );
    const markdown = renderMarkdown(report);
    expect(markdown).toContain("Merged does not mean the issue is fixed.");
    expect(markdown).toContain("Missing results do not prove no work exists.");
    expect(markdown).toContain("A closed issue does not prove a fix exists.");
    expect(markdown).toContain("2026-12-21T12:00:00.000Z");
    expect(markdown).toContain("timeline_truncated");
    expect(markdown).toContain("https://github.com/o/r/pull/1");
  });

  it("never emits an unsafe scheme as a link", () => {
    const report = buildReport(
      input({
        resources: {
          contributing: {
            label: "CONTRIBUTING",
            path: "CONTRIBUTING.md",
            url: "javascript:alert(1)",
          },
          pullRequestTemplate: null,
          documentedCommands: [],
          status: {
            communityProfile: "found",
            contributing: "found",
            pullRequestTemplate: "not_found",
          },
        },
      }),
    );
    const markdown = renderMarkdown(report);
    expect(markdown).not.toContain("](javascript:");
    expect(markdown).toContain("CONTRIBUTING");
  });

  it("bounds the related list", () => {
    const many = Array.from({ length: 35 }, (_, index) => pr(index + 1));
    const markdown = renderMarkdown(buildReport(input({ relatedPullRequests: many })));
    expect(markdown).toContain("5 more pull requests omitted");
  });

  it("renders a PR subject note, an incomplete empty state, resources, activity gaps and rate limits", () => {
    const markdown = renderMarkdown(
      buildReport(
        input({
          subjectKind: "pull_request",
          scope: {
            timelineEventsRead: 0,
            timelinePagesRead: 0,
            timelineTruncated: false,
            timelineComplete: false,
            enrichedPullRequests: 0,
            enrichmentLimit: 8,
            unsearchedWork: ["not performed for pull requests"],
            textSearch: { status: "not_eligible", matches: 0 },
          },
          partialSignals: [
            {
              kind: "merged_implementation_on_open_issue",
              message: "Possible partial work.",
              pullRequests: ["o/r#2"],
              needsHumanReview: true,
            },
          ],
          history: [
            {
              at: "2026-01-01T00:00:00Z",
              kind: "comment",
              summary: "Maintainer comment",
              actor: "m",
              url: "https://github.com/o/r/issues/1#issuecomment-1",
              quote: "Keep it small.",
            },
          ],
          resources: {
            contributing: {
              label: "CONTRIBUTING",
              path: "CONTRIBUTING.md",
              url: "https://github.com/o/r/blob/main/CONTRIBUTING.md",
              excerpt: "Run tests.",
            },
            pullRequestTemplate: null,
            documentedCommands: [
              {
                label: "cmd",
                path: "CONTRIBUTING.md",
                url: "https://github.com/o/r/blob/main/CONTRIBUTING.md",
                excerpt: "npm test",
              },
            ],
            status: {
              communityProfile: "found",
              contributing: "found",
              pullRequestTemplate: "not_found",
            },
          },
          activity: {
            mergedPullRequestsLast90Days: null,
            windowStart: "2026-09-22",
            incomplete: false,
            unavailableReason: "rate_limited",
          },
          rateLimit: [
            {
              resource: "core",
              limit: 60,
              remaining: 3,
              used: 57,
              resetAt: "2026-12-21T13:00:00Z",
              observedAt: "2026-12-21T12:00:00Z",
            },
          ],
        }),
      ),
    );
    expect(markdown).toContain("This URL points to a pull request");
    expect(markdown).toContain("timeline was incomplete");
    expect(markdown).toContain("Possible partial work");
    expect(markdown).toContain("Maintainer comment");
    expect(markdown).toContain("> Keep it small.");
    expect(markdown).toContain("CONTRIBUTING.md");
    expect(markdown).toContain("npm test");
    expect(markdown).toContain("Activity unavailable (rate_limited)");
    expect(markdown).toContain("core: 3 of 60 remaining");
    expect(markdown).toContain("community profile did not list this resource");
  });

  it("describes optional search costs without promising one request", () => {
    const markdown = renderMarkdown(buildReport(input()));
    expect(markdown).toMatch(/cached result uses no request/i);
    expect(markdown).toMatch(/retries can use more/i);
    expect(markdown).not.toMatch(/costs one search request/i);
  });

  it("is deterministic", () => {
    const report = buildReport(input({ relatedPullRequests: [pr(2), pr(1)] }));
    expect(renderMarkdown(report)).toBe(renderMarkdown(report));
    expect(JSON.stringify(report)).toBe(JSON.stringify(report));
  });
});
