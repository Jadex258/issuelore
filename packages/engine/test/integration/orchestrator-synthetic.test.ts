import { describe, expect, it } from "vitest";

import { AbortError } from "../../src/errors";
import { investigateIssue } from "../../src/investigate/orchestrator";
import { renderMarkdown } from "../../src/report/markdown";
import { makeEnvironment } from "../helpers/env";
import {
  ScriptedTransport,
  comment,
  crossReference,
  fileList,
  issuePayload,
  json,
  pullRequest,
  raw,
  repoPayload,
} from "../helpers/scripted";

const ISSUE_URL = "https://github.com/o/r/issues/1";

describe("staged investigation", () => {
  it("treats a PR returned by the issue endpoint explicitly", async () => {
    const transport = new ScriptedTransport([
      (request) => json(request, repoPayload),
      (request) =>
        json(
          request,
          issuePayload(5, {
            title: "A pull request",
            pull_request: { merged_at: null, html_url: "https://github.com/o/r/pull/5" },
          }),
        ),
    ]);
    const report = await investigateIssue(
      "https://github.com/o/r/pull/5",
      makeEnvironment(transport).deps,
    );
    expect(report.subjectKind).toBe("pull_request");
    expect(report.status).toBe("complete");
    expect(report.limitations.map((limitation) => limitation.code)).toContain(
      "input_is_pull_request",
    );
    expect(report.relatedPullRequests).toHaveLength(0);
    expect(transport.calls).toHaveLength(2);
  });

  it("stops pagination when a short page arrives", async () => {
    const transport = new ScriptedTransport([
      (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/repos/o/r") return json(request, repoPayload);
        if (url.pathname === "/repos/o/r/issues/1") return json(request, issuePayload());
        if (url.pathname.endsWith("/timeline")) {
          const page = Number(url.searchParams.get("page"));
          if (page === 1)
            return json(
              request,
              Array.from({ length: 100 }, () => comment("2026-01-01T00:00:00Z", "NONE")),
            );
          return json(request, []);
        }
        if (url.pathname.endsWith("/community/profile")) return json(request, { files: {} });
        if (url.pathname === "/search/issues")
          return json(request, { total_count: 0, incomplete_results: false, items: [] });
        throw new Error("unexpected");
      },
    ]);
    const report = await investigateIssue(ISSUE_URL, makeEnvironment(transport).deps);
    expect(report.scope.timelinePagesRead).toBe(2);
    expect(report.scope.timelineComplete).toBe(true);
    expect(report.limitations.map((limitation) => limitation.code)).not.toContain(
      "timeline_truncated",
    );
  });

  it("caps the timeline at three pages and reports truncation", async () => {
    const page = (fill: unknown[]) => [
      ...fill,
      ...Array.from({ length: 100 - fill.length }, () => comment("2026-01-01T00:00:00Z", "NONE")),
    ];
    const transport = new ScriptedTransport([
      (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/repos/o/r") return json(request, repoPayload);
        if (url.pathname === "/repos/o/r/issues/1") return json(request, issuePayload());
        if (url.pathname.endsWith("/timeline")) {
          const pageNumber = Number(url.searchParams.get("page"));
          return json(request, pageNumber <= 3 ? page([]) : []);
        }
        if (url.pathname.endsWith("/community/profile")) return json(request, { files: {} });
        if (url.pathname === "/search/issues")
          return json(request, { total_count: 0, incomplete_results: false, items: [] });
        throw new Error("unexpected");
      },
    ]);
    const report = await investigateIssue(ISSUE_URL, makeEnvironment(transport).deps);
    expect(report.scope.timelineEventsRead).toBe(300);
    expect(report.scope.timelineTruncated).toBe(true);
    expect(report.limitations.map((limitation) => limitation.code)).toContain("timeline_truncated");
  });

  it("keeps earlier findings when a later timeline page is rate limited", async () => {
    const transport = new ScriptedTransport([
      (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/repos/o/r") return json(request, repoPayload);
        if (url.pathname === "/repos/o/r/issues/1") return json(request, issuePayload());
        if (url.pathname.endsWith("/timeline")) {
          const page = Number(url.searchParams.get("page"));
          if (page === 1) {
            return json(request, [
              crossReference(1),
              ...Array.from({ length: 99 }, () => comment("2026-01-01T00:00:00Z", "NONE")),
            ]);
          }
          return json(
            request,
            { message: "API rate limit exceeded" },
            {
              status: 403,
              headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1766328000" },
            },
          );
        }
        if (url.pathname === "/search/issues")
          return json(request, { total_count: 0, incomplete_results: false, items: [] });
        throw new Error(`unexpected ${url.pathname}`);
      },
    ]);
    const report = await investigateIssue(ISSUE_URL, makeEnvironment(transport).deps);
    expect(report.status).toBe("partial");
    expect(report.relatedPullRequests).toHaveLength(1);
    expect(report.relatedPullRequests[0]?.relevance).toBe("uncertain");
    expect(report.limitations.map((limitation) => limitation.code)).toContain("rate_limited");
    expect(report.requests.core).toBe(4);
    expect(transport.calls).toHaveLength(5);
  });

  it("keeps a full 24-core-request investigation inside the budget", async () => {
    const transport = new ScriptedTransport([
      (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/repos/o/r") return json(request, repoPayload);
        if (url.pathname === "/repos/o/r/issues/1") return json(request, issuePayload());
        if (url.pathname.endsWith("/timeline")) {
          const page = Number(url.searchParams.get("page"));
          if (page === 1) {
            return json(request, [
              ...Array.from({ length: 30 }, (_, index) => crossReference(index + 1)),
              ...Array.from({ length: 70 }, () => comment("2026-01-01T00:00:00Z", "NONE")),
            ]);
          }
          return json(
            request,
            Array.from({ length: 100 }, () => comment("2026-01-01T00:00:00Z", "NONE")),
          );
        }
        const prMatch = /^\/repos\/o\/r\/pulls\/(\d+)$/.exec(url.pathname);
        if (prMatch) {
          const number = Number(prMatch[1]);
          if (number > 8) throw new Error(`Enrichment exceeded its cap: ${number}`);
          return json(request, pullRequest(number));
        }
        const filesMatch = /^\/repos\/o\/r\/pulls\/(\d+)\/files$/.exec(url.pathname);
        if (filesMatch) return json(request, fileList(["lib/src/x.ts"]));
        if (url.pathname.endsWith("/community/profile")) {
          return json(request, {
            files: {
              contributing: { html_url: "https://github.com/o/r/blob/main/CONTRIBUTING.md" },
              pull_request_template: {
                html_url: "https://github.com/o/r/blob/main/.github/PULL_REQUEST_TEMPLATE.md",
              },
            },
          });
        }
        if (url.pathname.includes("/contents/"))
          return raw(request, "Run `npm test` before a PR.\n");
        if (url.pathname === "/search/issues")
          return json(request, { total_count: 5, incomplete_results: false, items: [] });
        throw new Error(`unexpected ${url.pathname}`);
      },
    ]);
    const report = await investigateIssue(ISSUE_URL, makeEnvironment(transport).deps);
    expect(report.relatedPullRequests).toHaveLength(30);
    expect(report.scope.enrichedPullRequests).toBe(8);
    expect(report.requests.core).toBe(24);
    expect(report.requests.search).toBe(1);
    expect(report.relatedPullRequests.filter((pr) => pr.relevance === "uncertain")).toHaveLength(
      22,
    );
  });

  it("keeps a related PR when its file list is unavailable", async () => {
    const transport = new ScriptedTransport([
      (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/repos/o/r") return json(request, repoPayload);
        if (url.pathname === "/repos/o/r/issues/1") return json(request, issuePayload());
        if (url.pathname.endsWith("/timeline")) return json(request, [crossReference(1)]);
        if (url.pathname === "/repos/o/r/pulls/1") return json(request, pullRequest(1));
        if (url.pathname === "/repos/o/r/pulls/1/files")
          return json(request, { message: "Forbidden" }, { status: 403 });
        if (url.pathname.endsWith("/community/profile")) return json(request, { files: {} });
        if (url.pathname === "/search/issues")
          return json(request, { total_count: 0, incomplete_results: false, items: [] });
        throw new Error(`unexpected ${url.pathname}`);
      },
    ]);
    const report = await investigateIssue(ISSUE_URL, makeEnvironment(transport).deps);
    expect(report.relatedPullRequests).toHaveLength(1);
    expect(report.relatedPullRequests[0]?.relevance).toBe("uncertain");
    expect(report.relatedPullRequests[0]?.relevanceReason).toBe(
      "Files unavailable. Relevance is not guessed.",
    );
    expect(report.relatedPullRequests[0]?.lifecycle).toBe("open");
    expect(report.limitations.map((limitation) => limitation.code)).toContain("files_unavailable");
  });

  it("keeps identity and reports a missing community profile", async () => {
    const transport = new ScriptedTransport([
      (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/repos/o/r") return json(request, repoPayload);
        if (url.pathname === "/repos/o/r/issues/1") return json(request, issuePayload());
        if (url.pathname.endsWith("/timeline"))
          return json(request, [comment("2026-01-01T00:00:00Z", "NONE")]);
        if (url.pathname.endsWith("/community/profile"))
          return json(request, { message: "Not Found" }, { status: 404 });
        if (url.pathname === "/search/issues")
          return json(request, { total_count: 0, incomplete_results: false, items: [] });
        throw new Error(`unexpected ${url.pathname}`);
      },
    ]);
    const report = await investigateIssue(ISSUE_URL, makeEnvironment(transport).deps);
    expect(report.issue.ref).toEqual({ owner: "o", repo: "r", number: 1 });
    expect(report.resources.contributing).toBeNull();
    expect(report.limitations.map((limitation) => limitation.code)).toContain(
      "resource_unavailable",
    );
    expect((report.resources as { status?: { contributing?: string } }).status?.contributing).toBe(
      "unavailable",
    );
    const markdown = renderMarkdown(report);
    expect(markdown).toContain("could not be checked");
    expect(markdown).not.toContain("CONTRIBUTING: not found");
  });

  it("keeps a verified merged observation when enrichment fails", async () => {
    const transport = new ScriptedTransport([
      (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/repos/o/r") return json(request, repoPayload);
        if (url.pathname === "/repos/o/r/issues/1") return json(request, issuePayload());
        if (url.pathname.endsWith("/timeline"))
          return json(request, [
            crossReference(1, { state: "closed", mergedAt: "2026-02-01T00:00:00Z" }),
          ]);
        if (url.pathname === "/repos/o/r/pulls/1")
          return json(request, { message: "Forbidden" }, { status: 403 });
        if (url.pathname.endsWith("/community/profile")) return json(request, { files: {} });
        if (url.pathname === "/search/issues")
          return json(request, { total_count: 0, incomplete_results: false, items: [] });
        throw new Error(`unexpected ${url.pathname}`);
      },
    ]);
    const report = await investigateIssue(ISSUE_URL, makeEnvironment(transport).deps);
    expect(report.relatedPullRequests[0]?.lifecycle).toBe("merged");
    expect(report.limitations.map((limitation) => limitation.code)).toContain(
      "resource_unavailable",
    );
  });

  it("keeps a closed attempt unknown beyond the enrichment cap when the merge field is missing", async () => {
    const events = Array.from({ length: 9 }, (_, index) => {
      const event = crossReference(index + 1, { state: "closed" });
      delete (event.source.issue.pull_request as { merged_at?: string | null }).merged_at;
      return event;
    });
    const transport = new ScriptedTransport([
      (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/repos/o/r") return json(request, repoPayload);
        if (url.pathname === "/repos/o/r/issues/1") return json(request, issuePayload());
        if (url.pathname.endsWith("/timeline")) return json(request, events);
        if (url.pathname === "/repos/o/r/pulls/1") return json(request, pullRequest(1));
        if (url.pathname === "/repos/o/r/pulls/1/files")
          return json(request, fileList(["lib/a.ts"]));
        if (url.pathname.endsWith("/community/profile")) return json(request, { files: {} });
        if (url.pathname === "/search/issues")
          return json(request, { total_count: 0, incomplete_results: false, items: [] });
        throw new Error(`unexpected ${url.pathname}`);
      },
    ]);
    const report = await investigateIssue(
      ISSUE_URL,
      makeEnvironment(transport, { maxEnrichedPullRequests: 1 }).deps,
    );
    const ninth = report.relatedPullRequests.find((pr) => pr.number === 9);
    expect(ninth?.lifecycle).toBe("unknown");
    expect(ninth?.lifecycleReason).toContain("merge");
  });

  it("keeps identical PR numbers in different repositories separate", async () => {
    const transport = new ScriptedTransport([
      (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/repos/o/r") return json(request, repoPayload);
        if (url.pathname === "/repos/o/r/issues/1") return json(request, issuePayload());
        if (url.pathname.endsWith("/timeline")) {
          return json(request, [
            crossReference(7, { repo: { owner: "a", repo: "x" } }),
            crossReference(7, { repo: { owner: "b", repo: "y" } }),
          ]);
        }
        if (url.pathname === "/repos/a/x/pulls/7")
          return json(request, { ...pullRequest(7), html_url: "https://github.com/a/x/pull/7" });
        if (url.pathname === "/repos/a/x/pulls/7/files")
          return json(request, fileList(["lib/a.ts"]));
        if (url.pathname === "/repos/b/y/pulls/7")
          return json(request, { ...pullRequest(7), html_url: "https://github.com/b/y/pull/7" });
        if (url.pathname === "/repos/b/y/pulls/7/files")
          return json(request, fileList(["docs/b.md"]));
        if (url.pathname.endsWith("/community/profile")) return json(request, { files: {} });
        if (url.pathname === "/search/issues")
          return json(request, { total_count: 0, incomplete_results: false, items: [] });
        throw new Error(`unexpected ${url.pathname}`);
      },
    ]);
    const report = await investigateIssue(ISSUE_URL, makeEnvironment(transport).deps);
    expect(report.relatedPullRequests.map((pr) => pr.identity)).toEqual(["a/x#7", "b/y#7"]);
    expect(report.relatedPullRequests[0]?.url).toBe("https://github.com/a/x/pull/7");
    expect(report.relatedPullRequests[0]?.relevance).toBe("implementation");
    expect(report.relatedPullRequests[1]?.relevance).toBe("documentation");
    expect(transport.calls.some((call) => call.url.includes("/repos/a/x/pulls/7"))).toBe(true);
    expect(transport.calls.some((call) => call.url.includes("/repos/b/y/pulls/7"))).toBe(true);
  });

  it("extracts bounded same-repository mentions from a pull request body without a timeline fetch", async () => {
    const transport = new ScriptedTransport([
      (request) => json(request, repoPayload),
      (request) =>
        json(
          request,
          issuePayload(5, {
            pull_request: { merged_at: null, html_url: "https://github.com/o/r/pull/5" },
            body: "Related #2, again #2. Cross other/repo#3, zero #0, url https://github.com/o/r/issues/4, self #5, then #6 #7 #8 #9",
          }),
        ),
    ]);
    const report = await investigateIssue(
      "https://github.com/o/r/pull/5",
      makeEnvironment(transport).deps,
    );
    expect(report.issue.mentionedIssues).toEqual([2, 4, 6, 7, 8]);
    expect(JSON.stringify(report)).not.toContain("Related #2");
    expect(report.relatedPullRequests).toHaveLength(0);
    expect(report.scope.textSearch).toEqual({ status: "not_eligible", matches: 0 });
    expect(transport.calls).toHaveLength(2);
  });

  it("leaves the mention list empty when a pull request has no body", async () => {
    const transport = new ScriptedTransport([
      (request) => json(request, repoPayload),
      (request) =>
        json(
          request,
          issuePayload(5, {
            pull_request: { merged_at: null, html_url: "https://github.com/o/r/pull/5" },
          }),
        ),
    ]);
    const report = await investigateIssue(
      "https://github.com/o/r/pull/5",
      makeEnvironment(transport).deps,
    );
    expect(report.issue.mentionedIssues).toEqual([]);
  });

  it("keeps text-only hits separate and quotes the actual matching text", async () => {
    const transport = new ScriptedTransport([
      (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/repos/o/r") return json(request, repoPayload);
        if (url.pathname === "/repos/o/r/issues/1") return json(request, issuePayload());
        if (url.pathname.endsWith("/timeline"))
          return json(request, [comment("2026-01-01T00:00:00Z", "NONE")]);
        if (url.pathname.endsWith("/community/profile")) return json(request, { files: {} });
        if (url.pathname === "/search/issues") {
          const q = url.searchParams.get("q") ?? "";
          if (q.includes('"#1"')) {
            return json(request, {
              total_count: 2,
              incomplete_results: false,
              items: [
                {
                  number: 9,
                  title: "Only a longer number",
                  html_url: "https://github.com/o/r/pull/9",
                  repository_url: "https://api.github.com/repos/o/r",
                  pull_request: {},
                  body: "This mentions #10 only.",
                },
                {
                  number: 10,
                  title: "Real mention",
                  html_url: "https://github.com/o/r/pull/10",
                  repository_url: "https://api.github.com/repos/o/r",
                  pull_request: {},
                  body: "This mentions #1 and #10 in the same paragraph.",
                },
              ],
            });
          }
          return json(request, { total_count: 0, incomplete_results: false, items: [] });
        }
        throw new Error(`unexpected ${url.pathname}`);
      },
    ]);
    const report = await investigateIssue(
      ISSUE_URL,
      makeEnvironment(transport, { includeTextSearch: true }).deps,
    );
    expect(report.relatedPullRequests.map((pr) => pr.relationship)).toEqual(["textual", "textual"]);
    expect(report.scope.textSearch).toEqual({ status: "matches", matches: 2 });
    const withoutExcerpt = report.relatedPullRequests.find((pr) => pr.number === 9);
    const withExcerpt = report.relatedPullRequests.find((pr) => pr.number === 10);
    expect(withoutExcerpt?.evidence[0]?.refs[0]?.quote).toBeUndefined();
    expect(withoutExcerpt?.evidence[0]?.claim).toContain("No matching excerpt");
    const excerpt = withExcerpt?.evidence[0]?.refs[0]?.quote ?? "";
    expect(excerpt).toContain("#1");
    expect(excerpt.length).toBeLessThanOrEqual(260);
    expect(withExcerpt?.relevance).toBe("uncertain");
    expect(withExcerpt?.files).toBeNull();
    expect(report.partialSignals).toHaveLength(0);
    const markdown = renderMarkdown(report);
    expect(markdown).toContain("## Found by text search, not linked (2)");
    expect(markdown).toContain("#1 and #10");
  });

  it("does not start text search when linked work exists and keeps linked evidence", async () => {
    const transport = new ScriptedTransport([
      (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/repos/o/r") return json(request, repoPayload);
        if (url.pathname === "/repos/o/r/issues/1") return json(request, issuePayload());
        if (url.pathname.endsWith("/timeline")) return json(request, [crossReference(9)]);
        if (url.pathname === "/repos/o/r/pulls/9") return json(request, pullRequest(9));
        if (url.pathname === "/repos/o/r/pulls/9/files")
          return json(request, fileList(["lib/a.ts"]));
        if (url.pathname.endsWith("/community/profile")) return json(request, { files: {} });
        if (url.pathname === "/search/issues") {
          const q = url.searchParams.get("q") ?? "";
          if (q.includes('"#1"')) {
            return json(request, {
              total_count: 1,
              incomplete_results: false,
              items: [
                {
                  number: 9,
                  title: "Already linked",
                  html_url: "https://github.com/o/r/pull/9",
                  repository_url: "https://api.github.com/repos/o/r",
                  pull_request: {},
                  body: "Mentions #1",
                },
              ],
            });
          }
          return json(request, { total_count: 0, incomplete_results: false, items: [] });
        }
        throw new Error(`unexpected ${url.pathname}`);
      },
    ]);
    const report = await investigateIssue(
      ISSUE_URL,
      makeEnvironment(transport, { includeTextSearch: true }).deps,
    );
    expect(report.relatedPullRequests).toHaveLength(1);
    expect(report.relatedPullRequests[0]?.relationship).toBe("linked");
    expect(report.relatedPullRequests[0]?.evidence.length).toBeGreaterThan(0);
    expect(report.scope.textSearch).toEqual({ status: "not_eligible", matches: 0 });
    expect(report.requests.search).toBe(1);
  });

  it("lists a repeated search item once", async () => {
    const item = {
      number: 9,
      title: "Related work",
      html_url: "https://github.com/o/r/pull/9",
      repository_url: "https://api.github.com/repos/o/r",
      pull_request: {},
      body: "Mentions #1",
    };
    const transport = new ScriptedTransport([
      (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/repos/o/r") return json(request, repoPayload);
        if (url.pathname === "/repos/o/r/issues/1") return json(request, issuePayload());
        if (url.pathname.endsWith("/timeline")) return json(request, []);
        if (url.pathname.endsWith("/community/profile")) return json(request, { files: {} });
        if (url.pathname === "/search/issues") {
          const q = url.searchParams.get("q") ?? "";
          if (q.includes('"#1"'))
            return json(request, {
              total_count: 2,
              incomplete_results: false,
              items: [item, item],
            });
          return json(request, { total_count: 0, incomplete_results: false, items: [] });
        }
        throw new Error(`unexpected ${url.pathname}`);
      },
    ]);
    const report = await investigateIssue(
      ISSUE_URL,
      makeEnvironment(transport, { includeTextSearch: true }).deps,
    );
    expect(report.relatedPullRequests).toHaveLength(1);
    expect(report.scope.textSearch).toEqual({ status: "matches", matches: 1 });
  });

  it("does not run text search when the timeline is incomplete", async () => {
    const full = (fill: unknown[]) => [
      ...fill,
      ...Array.from({ length: 100 - fill.length }, () => comment("2026-01-01T00:00:00Z", "NONE")),
    ];
    const transport = new ScriptedTransport([
      (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/repos/o/r") return json(request, repoPayload);
        if (url.pathname === "/repos/o/r/issues/1") return json(request, issuePayload());
        if (url.pathname.endsWith("/timeline")) {
          const page = Number(url.searchParams.get("page"));
          return json(request, page <= 3 ? full([]) : []);
        }
        if (url.pathname.endsWith("/community/profile")) return json(request, { files: {} });
        if (url.pathname === "/search/issues")
          return json(request, { total_count: 0, incomplete_results: false, items: [] });
        throw new Error(`unexpected ${url.pathname}`);
      },
    ]);
    const report = await investigateIssue(
      ISSUE_URL,
      makeEnvironment(transport, { includeTextSearch: true }).deps,
    );
    expect(report.scope.timelineTruncated).toBe(true);
    expect(report.scope.textSearch).toEqual({ status: "not_eligible", matches: 0 });
    expect(report.requests.search).toBe(1);
  });

  it("escapes hostile text inside a quoted search excerpt", async () => {
    const hostile = '<img src=x onerror="alert(1)"> see #1';
    const transport = new ScriptedTransport([
      (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/repos/o/r") return json(request, repoPayload);
        if (url.pathname === "/repos/o/r/issues/1") return json(request, issuePayload());
        if (url.pathname.endsWith("/timeline")) return json(request, []);
        if (url.pathname.endsWith("/community/profile")) return json(request, { files: {} });
        if (url.pathname === "/search/issues") {
          const q = url.searchParams.get("q") ?? "";
          if (q.includes('"#1"')) {
            return json(request, {
              total_count: 1,
              incomplete_results: false,
              items: [
                {
                  number: 9,
                  title: "Hostile body",
                  html_url: "https://github.com/o/r/pull/9",
                  repository_url: "https://api.github.com/repos/o/r",
                  pull_request: {},
                  body: hostile,
                },
              ],
            });
          }
          return json(request, { total_count: 0, incomplete_results: false, items: [] });
        }
        throw new Error(`unexpected ${url.pathname}`);
      },
    ]);
    const report = await investigateIssue(
      ISSUE_URL,
      makeEnvironment(transport, { includeTextSearch: true }).deps,
    );
    const quote = report.relatedPullRequests[0]?.evidence[0]?.refs[0]?.quote ?? "";
    expect(quote).toContain("<img src=x");
    const markdown = renderMarkdown(report);
    expect(markdown).toContain("\\<img src=x");
    expect(markdown.match(/(?<!\\)<img/g)).toBeNull();
  });

  it("runs the optional text search only when asked and labels it textual", async () => {
    const searchQueries: string[] = [];
    const transport = new ScriptedTransport([
      (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/repos/o/r") return json(request, repoPayload);
        if (url.pathname === "/repos/o/r/issues/1") return json(request, issuePayload());
        if (url.pathname.endsWith("/timeline"))
          return json(request, [comment("2026-01-01T00:00:00Z", "NONE")]);
        if (url.pathname === "/search/issues") {
          const q = url.searchParams.get("q") ?? "";
          searchQueries.push(q);
          if (q.includes('"#1"')) {
            return json(request, {
              total_count: 1,
              incomplete_results: false,
              items: [
                {
                  number: 9,
                  title: "Related work",
                  html_url: "https://github.com/o/r/pull/9",
                  repository_url: "https://api.github.com/repos/o/r",
                  pull_request: {},
                },
              ],
            });
          }
          return json(request, { total_count: 0, incomplete_results: false, items: [] });
        }
        if (url.pathname.endsWith("/community/profile")) return json(request, { files: {} });
        throw new Error(`unexpected ${url.pathname}`);
      },
    ]);
    const report = await investigateIssue(
      ISSUE_URL,
      makeEnvironment(transport, { includeTextSearch: true }).deps,
    );
    expect(searchQueries).toHaveLength(2);
    expect(searchQueries[0]).toContain('"#1"');
    expect(report.relatedPullRequests).toHaveLength(1);
    expect(report.relatedPullRequests[0]?.relationship).toBe("textual");
    expect(report.requests.search).toBe(2);
    expect(report.scope.textSearch).toEqual({ status: "matches", matches: 1 });
  });
});

describe("failures and cancellation", () => {
  it("fails clearly on a malformed issue response", async () => {
    const transport = new ScriptedTransport([
      (request) => json(request, repoPayload),
      (request) => json(request, { number: 1 }),
    ]);
    await expect(
      investigateIssue(ISSUE_URL, makeEnvironment(transport).deps),
    ).rejects.toMatchObject({
      code: "malformed_response",
    });
  });

  it("maps an object-valued issue title to malformed_response", async () => {
    const transport = new ScriptedTransport([
      (request) => json(request, repoPayload),
      (request) => json(request, issuePayload(1, { title: { nested: "object" } })),
    ]);
    await expect(
      investigateIssue(ISSUE_URL, makeEnvironment(transport).deps),
    ).rejects.toMatchObject({
      code: "malformed_response",
    });
  });

  it("records dropped timeline events as a limitation", async () => {
    const transport = new ScriptedTransport([
      (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/repos/o/r") return json(request, repoPayload);
        if (url.pathname === "/repos/o/r/issues/1") return json(request, issuePayload());
        if (url.pathname.endsWith("/timeline")) {
          return json(request, [
            comment("2026-01-01T00:00:00Z", "NONE"),
            { event: "cross-referenced", created_at: "2026-01-01T00:00:00Z", source: {} },
          ]);
        }
        if (url.pathname.endsWith("/community/profile")) return json(request, { files: {} });
        if (url.pathname === "/search/issues")
          return json(request, { total_count: 0, incomplete_results: false, items: [] });
        throw new Error("unexpected");
      },
    ]);
    const report = await investigateIssue(ISSUE_URL, makeEnvironment(transport).deps);
    expect(report.scope.timelineEventsRead).toBe(1);
    expect(report.limitations.map((limitation) => limitation.code)).toContain("malformed_response");
  });

  it("aborts when the signal is aborted during a request", async () => {
    const controller = new AbortController();
    const transport = new ScriptedTransport([
      (request) => json(request, repoPayload),
      () => {
        controller.abort();
        return Promise.reject(new Error("Aborted"));
      },
    ]);
    await expect(
      investigateIssue(ISSUE_URL, makeEnvironment(transport, { signal: controller.signal }).deps),
    ).rejects.toBeInstanceOf(AbortError);
  });

  it("discards a response that arrives after cancellation", async () => {
    const controller = new AbortController();
    const transport = new ScriptedTransport([
      (request) => json(request, repoPayload),
      (request) => {
        controller.abort();
        return Promise.resolve(json(request, issuePayload()));
      },
    ]);
    await expect(
      investigateIssue(ISSUE_URL, makeEnvironment(transport, { signal: controller.signal }).deps),
    ).rejects.toBeInstanceOf(AbortError);
  });
});
