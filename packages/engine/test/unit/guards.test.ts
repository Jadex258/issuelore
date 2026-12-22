import { describe, expect, it } from "vitest";

import {
  GuardError,
  parseCommunityProfilePayload,
  parseIssuePayload,
  parsePullRequestFilesPayload,
  parsePullRequestPayload,
  parseRawContent,
  parseRepositoryPayload,
  parseSearchPayload,
  parseTimelinePayload,
} from "../../src/github/guards";

describe("runtime response guards", () => {
  it("accepts a minimal repository and rejects missing fields", () => {
    const repo = parseRepositoryPayload({
      full_name: "o/r",
      html_url: "https://github.com/o/r",
      description: null,
      stargazers_count: 1,
      forks_count: 2,
      open_issues_count: 3,
      default_branch: "main",
      archived: false,
      has_issues: true,
      pushed_at: null,
      license: null,
      owner: { type: "User" },
    });
    expect(repo.fullName).toBe("o/r");
    expect(repo.license).toBeNull();
    expect(() => parseRepositoryPayload({ full_name: "o/r" })).toThrow(GuardError);
    expect(() => parseRepositoryPayload(null)).toThrow(GuardError);
  });

  it("normalizes label shapes and detects the PR marker on an issue", () => {
    const issue = parseIssuePayload({
      number: 1,
      title: "t",
      state: "open",
      labels: ["a", { name: "b" }],
      user: { login: "u" },
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
      closed_at: null,
      comments: 0,
      html_url: "https://github.com/o/r/issues/1",
      locked: false,
      pull_request: { merged_at: null, html_url: "https://github.com/o/r/pull/1" },
    });
    expect(issue.labels).toEqual(["a", "b"]);
    expect(issue.isPullRequest).toBe(true);
  });

  it("rejects an object-valued issue title", () => {
    expect(() =>
      parseIssuePayload({
        number: 1,
        title: { nested: "object" },
        state: "open",
        labels: [],
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
        comments: 0,
        html_url: "https://github.com/o/r/issues/1",
      }),
    ).toThrow(GuardError);
  });

  it("rejects an issue with an invalid state", () => {
    expect(() =>
      parseIssuePayload({
        number: 1,
        title: "t",
        state: "openish",
        labels: [],
        created_at: "x",
        updated_at: "x",
        comments: 0,
        html_url: "x",
      }),
    ).toThrow(GuardError);
  });

  it("reads the REST cross-reference shape from source.issue", () => {
    const parsed = parseTimelinePayload([
      {
        event: "cross-referenced",
        created_at: "2026-01-01T00:00:00Z",
        actor: { login: "a" },
        source: {
          type: "issue",
          issue: {
            repository_url: "https://api.github.com/repos/o/r",
            number: 5,
            title: "pr",
            state: "closed",
            html_url: "https://github.com/o/r/pull/5",
            pull_request: {
              merged_at: "2026-01-02T00:00:00Z",
              html_url: "https://github.com/o/r/pull/5",
            },
            draft: false,
            closed_at: "2026-01-02T00:00:00Z",
            created_at: "2026-01-01T00:00:00Z",
            user: { login: "b" },
          },
        },
      },
      { event: "cross-referenced", created_at: "2026-01-01T00:00:00Z", source: { issue: {} } },
      { event: "commented", created_at: "2026-01-01T00:00:00Z", body: "hi" },
    ]);
    expect(parsed.events).toHaveLength(2);
    expect(parsed.dropped).toBe(1);
    const first = parsed.events[0];
    expect(first?.event).toBe("cross-referenced");
    if (first?.event === "cross-referenced") {
      expect(first.source.isPullRequest).toBe(true);
      expect(first.source.mergedAt).toBe("2026-01-02T00:00:00Z");
      expect(first.source.repo).toEqual({ owner: "o", repo: "r" });
    }
  });

  it("rejects a non-array timeline", () => {
    expect(() => parseTimelinePayload({})).toThrow(GuardError);
  });

  it("parses pull requests and file lists", () => {
    const pr = parsePullRequestPayload({
      number: 1,
      title: "t",
      state: "closed",
      merged_at: "2026-01-01T00:00:00Z",
      closed_at: "2026-01-01T00:00:00Z",
      created_at: "2025-12-01T00:00:00Z",
      html_url: "https://github.com/o/r/pull/1",
      user: { login: "u" },
      draft: false,
    });
    expect(pr.mergedAt).toBe("2026-01-01T00:00:00Z");
    const files = parsePullRequestFilesPayload([
      { filename: "a.ts", status: "modified", additions: 1, deletions: 2, changes: 3 },
    ]);
    expect(files[0]?.filename).toBe("a.ts");
    expect(() => parsePullRequestFilesPayload({})).toThrow(GuardError);
  });

  it("tolerates missing community files and rejects a non-object profile", () => {
    expect(parseCommunityProfilePayload({ files: {} })).toEqual({
      contributing: null,
      pullRequestTemplate: null,
    });
    expect(() => parseCommunityProfilePayload([])).toThrow(GuardError);
  });

  it("bounds and validates raw content", () => {
    expect(parseRawContent("hello", 3)).toEqual({ text: "hel", truncated: true });
    expect(parseRawContent("hello")).toEqual({ text: "hello", truncated: false });
    expect(() => parseRawContent("bad\u0000text")).toThrow(GuardError);
  });

  it("parses search results and keeps the incomplete flag", () => {
    const search = parseSearchPayload({
      total_count: 3,
      incomplete_results: true,
      items: [
        {
          number: 1,
          title: "t",
          html_url: "https://github.com/o/r/pull/1",
          repository_url: "https://api.github.com/repos/o/r",
          pull_request: {},
        },
      ],
    });
    expect(search.totalCount).toBe(3);
    expect(search.incomplete).toBe(true);
    expect(search.items[0]?.isPullRequest).toBe(true);
    expect(search.items[0]?.body).toBeNull();
    expect(() => parseSearchPayload({ total_count: "3", items: [] })).toThrow(GuardError);
  });

  it("bounds issue and search source text and rejects non-string bodies", () => {
    const issue = parseIssuePayload({
      number: 1,
      title: "t",
      state: "open",
      labels: [],
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
      comments: 0,
      html_url: "https://github.com/o/r/issues/1",
      body: "x".repeat(120_000),
    });
    expect(issue.body?.length).toBe(100_000);

    const search = parseSearchPayload({
      total_count: 1,
      items: [
        {
          number: 1,
          title: "t",
          html_url: "https://github.com/o/r/pull/1",
          repository_url: "https://api.github.com/repos/o/r",
          pull_request: {},
          body: "y".repeat(30_000),
        },
      ],
    });
    expect(search.items[0]?.body?.length).toBe(20_000);

    expect(() =>
      parseSearchPayload({
        total_count: 1,
        items: [
          {
            number: 1,
            title: "t",
            html_url: "https://github.com/o/r/pull/1",
            repository_url: "https://api.github.com/repos/o/r",
            pull_request: {},
            body: { not: "text" },
          },
        ],
      }),
    ).toThrow(GuardError);
  });
});
