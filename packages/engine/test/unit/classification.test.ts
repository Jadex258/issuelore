import { describe, expect, it } from "vitest";

import {
  lifecycleFromPullRequest,
  lifecycleFromTimelineSource,
} from "../../src/classify/lifecycle";
import { classifyPath, classifyRelevance, summarizeFiles } from "../../src/classify/relevance";
import { detectPartialSignals } from "../../src/classify/partial";
import type { RelatedPullRequest } from "../../src/domain/types";
import { parsePullRequestPayload, parseTimelinePayload } from "../../src/github/guards";

function timelineSource(pullRequest: Record<string, unknown> | null, state = "closed") {
  const parsed = parseTimelinePayload([
    {
      event: "cross-referenced",
      created_at: "2026-01-01T00:00:00Z",
      source: {
        type: "issue",
        issue: {
          repository_url: "https://api.github.com/repos/o/r",
          number: 7,
          title: "t",
          state,
          html_url: "https://github.com/o/r/pull/7",
          pull_request: pullRequest,
          draft: false,
          closed_at: "2026-02-01T00:00:00Z",
          created_at: "2026-01-01T00:00:00Z",
          user: { login: "u" },
        },
      },
    },
  ]);
  const event = parsed.events[0];
  if (!event || event.event !== "cross-referenced") throw new Error("cross-reference was dropped");
  return event.source;
}

describe("lifecycle classification", () => {
  it("prefers merged over closed", () => {
    expect(
      lifecycleFromPullRequest({
        number: 1,
        title: "t",
        state: "closed",
        mergedAt: "2026-01-01T00:00:00Z",
        mergedAtKnown: true,
        closedAt: "2026-01-01T00:00:00Z",
        createdAt: "2025-01-01T00:00:00Z",
        htmlUrl: "https://github.com/o/r/pull/1",
        author: "u",
        draft: false,
      }).state,
    ).toBe("merged");
  });

  it("distinguishes closed unmerged, open and draft", () => {
    const base = {
      number: 1,
      title: "t",
      state: "closed" as const,
      mergedAt: null,
      mergedAtKnown: true,
      closedAt: "2026-01-01T00:00:00Z",
      createdAt: "2025-01-01T00:00:00Z",
      htmlUrl: "https://github.com/o/r/pull/1",
      author: "u",
      draft: false,
    };
    expect(lifecycleFromPullRequest(base).state).toBe("closed_unmerged");
    expect(lifecycleFromPullRequest({ ...base, state: "open", closedAt: null }).state).toBe("open");
    expect(
      lifecycleFromPullRequest({ ...base, state: "open", closedAt: null, draft: true }).state,
    ).toBe("draft");
  });

  it("keeps a closed PR unknown when the merge field is missing", () => {
    const source = timelineSource({ html_url: "https://github.com/o/r/pull/7" });
    expect(lifecycleFromTimelineSource(source).state).toBe("unknown");
  });

  it("accepts an explicit null merge field as closed unmerged", () => {
    const source = timelineSource({ html_url: "https://github.com/o/r/pull/7", merged_at: null });
    expect(lifecycleFromTimelineSource(source).state).toBe("closed_unmerged");
  });

  it("treats an open PR with a merge timestamp as contradictory and unknown", () => {
    const source = timelineSource(
      { html_url: "https://github.com/o/r/pull/7", merged_at: "2026-02-01T00:00:00Z" },
      "open",
    );
    expect(lifecycleFromTimelineSource(source).state).toBe("unknown");
  });

  it("accepts a merge timestamp for a closed PR", () => {
    const source = timelineSource({
      html_url: "https://github.com/o/r/pull/7",
      merged_at: "2026-02-01T00:00:00Z",
    });
    expect(lifecycleFromTimelineSource(source).state).toBe("merged");
  });

  it("drops a malformed merge field at the runtime guard", () => {
    const parsed = parseTimelinePayload([
      {
        event: "cross-referenced",
        created_at: "2026-01-01T00:00:00Z",
        source: {
          issue: {
            repository_url: "https://api.github.com/repos/o/r",
            number: 7,
            title: "t",
            state: "closed",
            html_url: "https://github.com/o/r/pull/7",
            pull_request: { merged_at: 12345 },
          },
        },
      },
    ]);
    expect(parsed.events).toHaveLength(0);
    expect(parsed.dropped).toBe(1);
  });

  it("keeps a missing merge field unknown for PR detail responses", () => {
    const pr = parsePullRequestPayload({
      number: 7,
      title: "t",
      state: "closed",
      closed_at: "2026-02-01T00:00:00Z",
      created_at: "2026-01-01T00:00:00Z",
      html_url: "https://github.com/o/r/pull/7",
      user: { login: "u" },
      draft: false,
    });
    expect(lifecycleFromPullRequest(pr).state).toBe("unknown");
  });

  it("reads merged_at from the timeline source's pull_request object", () => {
    const source = {
      repo: { owner: "o", repo: "r" },
      number: 1,
      title: "t",
      state: "closed",
      htmlUrl: "https://github.com/o/r/pull/1",
      mergedAt: "2026-01-01T00:00:00Z",
      mergedAtKnown: true,
      draft: false,
      isPullRequest: true,
      closedAt: "2026-01-01T00:00:00Z",
      createdAt: null,
      author: null,
    };
    expect(lifecycleFromTimelineSource(source).state).toBe("merged");
  });
});

describe("path and relevance classification", () => {
  it("classifies paths in a fixed order", () => {
    expect(classifyPath("README.md")).toBe("docs");
    expect(classifyPath("docs/guide.html")).toBe("docs");
    expect(classifyPath("CHANGELOG.md")).toBe("meta");
    expect(classifyPath(".github/workflows/ci.yml")).toBe("meta");
    expect(classifyPath("test/parser_test.dart")).toBe("tests");
    expect(classifyPath("lib/src/parser.dart")).toBe("source");
    expect(classifyPath("assets/logo.png")).toBe("other");
  });

  it("summarizes files", () => {
    expect(
      summarizeFiles([
        { filename: "lib/a.ts" },
        { filename: "README.md" },
        { filename: "test/a.test.ts" },
      ]),
    ).toEqual({ total: 3, source: 1, docs: 1, tests: 1, meta: 0, other: 0 });
  });

  it("calls a docs PR with example code documentation, not implementation", () => {
    const result = classifyRelevance(
      [{ filename: "README.md" }, { filename: "CHANGELOG.md" }, { filename: "pubspec.yaml" }],
      "docs: show how to limit decoded image size",
    );
    expect(result.relevance).toBe("documentation");
    expect(result.reason).toContain("Documentation only");
  });

  it("does not let a docs title override source files", () => {
    const result = classifyRelevance([{ filename: "lib/a.ts" }], "docs: fix parser");
    expect(result.relevance).toBe("implementation");
    expect(result.reason).toContain("Source files");
  });

  it("marks mixed changes", () => {
    const result = classifyRelevance(
      [{ filename: "lib/a.ts" }, { filename: "docs/a.md" }],
      "improve parser",
    );
    expect(result.relevance).toBe("mixed");
  });

  it("marks test-only and meta-only changes", () => {
    expect(classifyRelevance([{ filename: "test/a.test.ts" }], "add coverage").relevance).toBe(
      "test_only",
    );
    expect(classifyRelevance([{ filename: "CHANGELOG.md" }], "release").relevance).toBe("meta");
  });

  it("abstains when no file list exists", () => {
    const result = classifyRelevance(null, "fix: something");
    expect(result.relevance).toBe("uncertain");
    expect(result.reason).toContain("not guessed");
  });
});

function related(overrides: Partial<RelatedPullRequest>): RelatedPullRequest {
  return {
    identity: "o/r#1",
    repo: { owner: "o", repo: "r" },
    number: 1,
    title: "t",
    author: "u",
    url: "https://github.com/o/r/pull/1",
    lifecycle: "merged",
    lifecycleReason: "merged",
    relationship: "linked",
    relevance: "implementation",
    relevanceReason: "source",
    createdAt: null,
    mergedAt: "2026-01-01T00:00:00Z",
    closedAt: null,
    draft: false,
    files: null,
    filesTruncated: false,
    evidence: [],
    confidence: "likely",
    ...overrides,
  };
}

describe("partial-work signals", () => {
  it("flags a merged implementation on an open issue as needing review", () => {
    const signals = detectPartialSignals({ state: "open", isPullRequest: false }, [related({})]);
    expect(signals).toHaveLength(1);
    expect(signals[0]?.needsHumanReview).toBe(true);
    expect(signals[0]?.message).toContain("may address part");
    expect(signals[0]?.message).toContain("Maintainers decide");
  });

  it("does not flag docs-only merges or closed issues", () => {
    expect(
      detectPartialSignals({ state: "open", isPullRequest: false }, [
        related({ relevance: "documentation" }),
      ]),
    ).toHaveLength(0);
    expect(
      detectPartialSignals({ state: "closed", isPullRequest: false }, [related({})]),
    ).toHaveLength(0);
  });
});
