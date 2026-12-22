import { describe, expect, it } from "vitest";

import { dedupeByIdentity, lifecyclePriority } from "../../src/classify/relationship";
import { buildHistory } from "../../src/investigate/history";
import type { TimelineEvent } from "../../src/github/guards";

describe("identity and deduplication", () => {
  it("merges the same identity and keeps evidence", () => {
    const result = dedupeByIdentity([
      { identity: "o/r#1", evidence: ["a"] },
      { identity: "o/r#1", evidence: ["b"] },
      { identity: "o/r#2", evidence: ["c"] },
    ]);
    expect(result.items).toHaveLength(2);
    expect(result.duplicates).toBe(1);
    expect(result.items[0]?.evidence).toEqual(["a", "b"]);
  });

  it("keeps identical PR numbers in different repositories separate", () => {
    const result = dedupeByIdentity([
      { identity: "a/x#7", repo: "a/x" },
      { identity: "b/y#7", repo: "b/y" },
    ]);
    expect(result.items).toHaveLength(2);
    expect(result.duplicates).toBe(0);
  });

  it("orders lifecycle states by how much attention they deserve", () => {
    const order = ["unknown", "closed_unmerged", "draft", "open", "merged"].sort(
      (a, b) => lifecyclePriority(a as never) - lifecyclePriority(b as never),
    );
    expect(order).toEqual(["merged", "open", "draft", "closed_unmerged", "unknown"]);
  });
});

describe("history condensation", () => {
  const events: TimelineEvent[] = [
    {
      event: "cross-referenced",
      at: "2026-01-02T00:00:00Z",
      actor: "a",
      source: {
        repo: { owner: "o", repo: "r" },
        number: 2,
        title: "pr",
        state: "open",
        htmlUrl: "https://github.com/o/r/pull/2",
        mergedAt: null,
        mergedAtKnown: true,
        draft: false,
        isPullRequest: true,
        closedAt: null,
        createdAt: null,
        author: "a",
      },
    },
    {
      event: "commented",
      at: "2026-01-03T00:00:00Z",
      actor: "m",
      body: "Please keep the token stream.",
      authorAssociation: "MEMBER",
      url: "https://github.com/o/r/issues/1#issuecomment-1",
    },
    {
      event: "commented",
      at: "2026-01-04T00:00:00Z",
      actor: "x",
      body: "drive-by",
      authorAssociation: "NONE",
      url: null,
    },
    { event: "assigned", at: "2026-01-05T00:00:00Z", actor: "m", assignee: "b" },
    { event: "other", at: "2026-01-06T00:00:00Z", actor: "m", name: "connected", detail: null },
  ];

  it("keeps maintainer comments, cross-references and meaningful events only", () => {
    const result = buildHistory(events, 100);
    expect(result.entries.map((entry) => entry.kind)).toEqual([
      "cross_reference",
      "comment",
      "assigned",
      "other",
    ]);
    expect(result.maintainerComments).toBe(1);
    expect(result.entries.find((entry) => entry.kind === "comment")?.quote).toBe(
      "Please keep the token stream.",
    );
  });

  it("caps entries and reports what was omitted", () => {
    const result = buildHistory(events, 2);
    expect(result.entries).toHaveLength(2);
    expect(result.omitted).toBe(2);
  });

  it("maps state changes, labels, milestones, commit references and known other events", () => {
    const result = buildHistory(
      [
        { event: "closed", at: "2026-01-01T00:00:00Z", actor: "m", stateReason: "completed" },
        { event: "reopened", at: "2026-01-02T00:00:00Z", actor: "m", stateReason: null },
        { event: "labeled", at: "2026-01-03T00:00:00Z", actor: "m", label: "bug" },
        { event: "milestoned", at: "2026-01-04T00:00:00Z", actor: "m", milestone: "v1" },
        { event: "referenced", at: "2026-01-05T00:00:00Z", actor: "m", sha: "abcdef1234" },
        { event: "other", at: "2026-01-06T00:00:00Z", actor: "m", name: "locked", detail: null },
        {
          event: "other",
          at: "2026-01-07T00:00:00Z",
          actor: "m",
          name: "unmapped-event",
          detail: null,
        },
      ],
      100,
    );
    expect(result.entries.map((entry) => entry.kind)).toEqual([
      "closed",
      "reopened",
      "labeled",
      "milestoned",
      "commit_reference",
      "other",
    ]);
    expect(result.entries[0]?.summary).toContain("completed");
    expect(result.entries[4]?.summary).toContain("abcdef1");
  });

  it("caps long quotes", () => {
    const result = buildHistory(
      [
        {
          event: "commented",
          at: "2026-01-03T00:00:00Z",
          actor: "m",
          body: "x".repeat(500),
          authorAssociation: "OWNER",
          url: null,
        },
      ],
      10,
    );
    const quote = result.entries[0]?.quote ?? "";
    expect(quote.length).toBeLessThanOrEqual(281);
    expect(quote.endsWith("…")).toBe(true);
  });
});
