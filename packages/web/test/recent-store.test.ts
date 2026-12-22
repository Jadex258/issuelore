import { renderMarkdown } from "@issuelore/engine";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  RECENT_KEY,
  RECENT_LIMIT,
  clearRecent,
  loadRecent,
  saveRecent,
} from "../src/lib/recent-store";
import {
  makeNumberedReport,
  makeRelated,
  makeReport,
  makeScope,
  makeTextSearch,
} from "./helpers/report";

beforeEach(() => {
  window.localStorage.clear();
});

describe("recent investigations", () => {
  it("restores a legacy report without text-search or mention fields conservatively", () => {
    saveRecent(makeNumberedReport(1), "2026-12-21T12:00:00.000Z");
    const payload = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    delete payload.entries[0].report.scope.textSearch;
    delete payload.entries[0].report.issue.mentionedIssues;
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));

    const restored = loadRecent().entries[0]?.report;
    expect(restored?.scope.textSearch).toEqual({ status: "not_recorded", matches: 0 });
    expect(restored?.issue.mentionedIssues).toEqual([]);
  });

  it("keeps a textual match, its relationship and its quote across save and reload", () => {
    const textual = makeRelated({
      number: 9,
      relationship: "textual",
      lifecycle: "unknown",
      relevance: "uncertain",
      mergedAt: null,
      files: null,
      evidence: [
        {
          claim: "Found by text search; not linked from the timeline.",
          tier: "E3",
          refs: [
            {
              kind: "quote",
              url: "https://github.com/o/r/pull/9",
              quote: "This mentions #1 and not #10.",
            },
          ],
        },
      ],
    });
    const report = makeReport({
      relatedPullRequests: [textual],
      scope: makeScope({ textSearch: makeTextSearch("matches", 1) }),
    });
    expect(saveRecent(report, "2026-12-21T12:00:00.000Z").saved).toBe(true);
    const restored = loadRecent().entries[0]?.report.relatedPullRequests[0];
    expect(restored?.relationship).toBe("textual");
    expect(restored?.relevance).toBe("uncertain");
    expect(restored?.evidence[0]?.refs[0]?.quote).toBe("This mentions #1 and not #10.");
    expect(loadRecent().entries[0]?.report.scope.textSearch).toEqual({
      status: "matches",
      matches: 1,
    });
  });

  it("rejects a stored text-search count that the listed matches do not support", () => {
    saveRecent(makeNumberedReport(1), "2026-12-21T12:00:00.000Z");
    const payload = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    payload.entries[0].report.scope.textSearch = { status: "matches", matches: 3 };
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));
    expect(loadRecent().entries).toHaveLength(0);
    expect(loadRecent().problem).toBe("dropped");
  });

  it("keeps the omitted-evidence reason across save and reload", () => {
    const report = makeReport({
      limitations: [
        {
          code: "resource_unavailable",
          message:
            "1 related pull request had no usable evidence and was omitted. Its state is unknown instead of being shown as fact.",
          scope: "related",
        },
      ],
    });
    expect(saveRecent(report, "2026-12-21T12:00:00.000Z").saved).toBe(true);
    const restored = loadRecent().entries[0]?.report;
    expect(restored?.relatedPullRequests).toHaveLength(0);
    expect(restored?.limitations[0]?.code).toBe("resource_unavailable");
    expect(restored?.limitations[0]?.message).toContain("unknown");
  });

  it("rejects a stored report whose related PR has no evidence", () => {
    saveRecent(makeNumberedReport(1), "2026-12-21T12:00:00.000Z");
    const payload = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    payload.entries[0].report.relatedPullRequests[0].evidence = [];
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));
    expect(loadRecent().entries).toHaveLength(0);
    expect(loadRecent().problem).toBe("dropped");
  });

  it("saves and restores a validated report", () => {
    const report = makeNumberedReport(1, "First");
    const result = saveRecent(report, "2026-12-21T12:00:00.000Z");
    expect(result.saved).toBe(true);
    const load = loadRecent();
    expect(load.problem).toBeNull();
    expect(load.entries).toHaveLength(1);
    expect(load.entries[0]?.title).toBe("First");
    expect(load.entries[0]?.report.input.canonical).toBe("https://github.com/o/r/issues/1");
  });

  it("keeps at most five entries and replaces the same canonical issue", () => {
    for (let index = 1; index <= 6; index++) {
      saveRecent(makeNumberedReport(index), "2026-12-21T12:00:00.000Z");
    }
    let entries = loadRecent().entries;
    expect(entries).toHaveLength(RECENT_LIMIT);
    expect(entries[0]?.number).toBe(6);
    expect(entries.map((entry) => entry.number)).not.toContain(1);

    saveRecent(makeNumberedReport(3, "Updated three"), "2026-12-21T13:00:00.000Z");
    entries = loadRecent().entries;
    expect(entries).toHaveLength(RECENT_LIMIT);
    expect(entries[0]?.title).toBe("Updated three");
  });

  it("ignores corrupted JSON instead of crashing", () => {
    window.localStorage.setItem(RECENT_KEY, "{not json");
    expect(loadRecent()).toEqual({ entries: [], problem: "corrupted" });
  });

  it("drops obsolete, malformed and unsafe entries", () => {
    const report = makeNumberedReport(1);
    saveRecent(report, "2026-12-21T12:00:00.000Z");
    const raw = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    const unsafe = JSON.parse(JSON.stringify(raw.entries[0]));
    unsafe.report.relatedPullRequests[0].url = "javascript:alert(1)";
    window.localStorage.setItem(
      RECENT_KEY,
      JSON.stringify({
        version: 1,
        entries: [raw.entries[0], unsafe, { version: 2, savedAt: "2026-12-21T12:00:00.000Z" }],
      }),
    );
    const load = loadRecent();
    expect(load.entries).toHaveLength(1);
    expect(load.problem).toBe("dropped");
  });

  it("survives a stored entry whose report input is missing", () => {
    saveRecent(makeNumberedReport(1), "2026-12-21T12:00:00.000Z");
    const payload = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    delete payload.entries[0].report.input;
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));

    expect(loadRecent().entries).toHaveLength(0);
    expect(loadRecent().problem).toBe("dropped");
    expect(() => saveRecent(makeNumberedReport(2), "2026-12-21T12:00:00.000Z")).not.toThrow();
    const load = loadRecent();
    expect(load.entries.map((entry) => entry.number)).toEqual([2]);
  });

  it("drops an entry with a damaged nested scope or evidence field", () => {
    saveRecent(makeNumberedReport(1), "2026-12-21T12:00:00.000Z");
    const payload = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    delete payload.entries[0].report.scope;
    payload.entries[0].report.relatedPullRequests[0].evidence = "not an array";
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));
    expect(loadRecent().entries).toHaveLength(0);
    expect(loadRecent().problem).toBe("dropped");
  });

  it("keeps the valid entries of a mixed list and enforces the size cap on load", () => {
    saveRecent(makeNumberedReport(1), "2026-12-21T12:00:00.000Z");
    saveRecent(makeNumberedReport(2), "2026-12-21T12:00:00.000Z");
    const payload = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    payload.entries.push({
      version: 1,
      savedAt: "2026-12-21T12:00:00.000Z",
      report: { schemaVersion: 1 },
    });
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));
    const load = loadRecent();
    expect(load.entries.map((entry) => entry.number).sort()).toEqual([1, 2]);
    expect(load.problem).toBe("dropped");

    for (let index = 3; index <= 5; index++) {
      saveRecent(makeNumberedReport(index), "2026-12-21T12:00:00.000Z");
    }
    const five = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    for (const entry of five.entries) {
      entry.report.issue.title = "x".repeat(19 * 1024);
    }
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(five));
    const oversized = loadRecent();
    expect(oversized.entries.length).toBeLessThan(5);
    expect(oversized.problem).toBe("oversized");
  });

  it("restores an older entry that predates provenance fields, conservatively", () => {
    saveRecent(makeNumberedReport(1), "2026-12-21T12:00:00.000Z");
    const payload = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    const report = payload.entries[0].report;
    delete report.dataOrigin;
    delete report.requests.successful;
    delete report.requests.notModified;
    delete report.requests.failed;
    delete report.requests.lastResponseAt;
    report.input.original = "https://github.com/o/r/issues/1?secret=MARKER#MARKER";
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));

    const load = loadRecent();
    expect(load.entries).toHaveLength(1);
    const restored = load.entries[0]?.report;
    expect(restored?.dataOrigin).toBe("network");
    expect(restored?.input.original).toBe("https://github.com/o/r/issues/1");
    expect(JSON.stringify(restored)).not.toContain("MARKER");
  });

  it("keeps missing legacy outcome counts explicitly unavailable", () => {
    saveRecent(makeNumberedReport(1), "2026-12-21T12:00:00.000Z");
    const payload = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    const report = payload.entries[0].report;
    delete report.dataOrigin;
    delete report.requests.successful;
    delete report.requests.notModified;
    delete report.requests.failed;
    delete report.requests.lastResponseAt;
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));

    const load = loadRecent();
    expect(load.entries).toHaveLength(1);
    const restored = load.entries[0]?.report;
    expect(restored?.dataOrigin).toBe("network");
    expect(restored?.requests.successful).toBeNull();
    expect(restored?.requests.notModified).toBeNull();
    expect(restored?.requests.failed).toBeNull();
    expect(restored?.requests.lastResponseAt).toBeNull();
    const markdown = renderMarkdown(restored!);
    expect(markdown).toMatch(/outcome counts.*unavailable/i);
    expect(markdown).not.toMatch(/0 successful response/);

    saveRecent(restored!, "2026-12-21T13:00:00.000Z");
    const again = loadRecent().entries.find((entry) => entry.number === 1)?.report;
    expect(again?.requests.successful).toBeNull();
  });

  it("rejects a stored origin that contradicts known totals but keeps a valid neighbor", () => {
    saveRecent(makeNumberedReport(1), "2026-12-21T12:00:00.000Z");
    saveRecent(makeNumberedReport(2), "2026-12-21T12:00:00.000Z");
    const payload = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    const bad = payload.entries.find((entry: { number: number }) => entry.number === 2);
    bad.report.dataOrigin = "cache";
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));
    const load = loadRecent();
    expect(load.entries.map((entry) => entry.number)).toEqual([1]);
    expect(load.problem).toBe("dropped");
  });

  it("rejects impossible request counts", () => {
    saveRecent(makeNumberedReport(1), "2026-12-21T12:00:00.000Z");
    const payload = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    const requests = payload.entries[0].report.requests;
    requests.core = 999;
    requests.successful = 8;
    requests.failed = 8;
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));
    expect(loadRecent().entries).toHaveLength(0);
    expect(loadRecent().problem).toBe("dropped");
  });

  it("derives cache and mixed origins for legacy entries without outcomes", () => {
    for (const [total, cacheHits, expected] of [
      [0, 12, "cache"],
      [2, 3, "mixed"],
      [4, 0, "network"],
    ] as const) {
      window.localStorage.clear();
      saveRecent(makeNumberedReport(1), "2026-12-21T12:00:00.000Z");
      const payload = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
      const report = payload.entries[0].report;
      delete report.dataOrigin;
      delete report.requests.successful;
      delete report.requests.notModified;
      delete report.requests.failed;
      delete report.requests.lastResponseAt;
      report.requests.total = total;
      report.requests.core = total;
      report.requests.search = 0;
      report.requests.cacheHits = cacheHits;
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));
      const entry = loadRecent().entries[0];
      expect(entry?.report.dataOrigin).toBe(expected);
      expect(entry?.report.requests.failed).toBeNull();
    }
  });

  it("keeps partially recorded outcomes explicit", () => {
    saveRecent(makeNumberedReport(1), "2026-12-21T12:00:00.000Z");
    const payload = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    delete payload.entries[0].report.requests.failed;
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));
    const restored = loadRecent().entries[0]?.report;
    expect(restored?.requests.failed).toBeNull();
    expect(renderMarkdown(restored!)).toMatch(/Recorded outcomes:.*rest were not recorded/i);
  });

  it("persists an upgraded legacy entry across a real save and reload", () => {
    saveRecent(makeNumberedReport(1), "2026-12-21T12:00:00.000Z");
    const payload = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    const report = payload.entries[0].report;
    delete report.dataOrigin;
    delete report.requests.successful;
    delete report.requests.notModified;
    delete report.requests.failed;
    delete report.requests.lastResponseAt;
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));

    const restored = loadRecent().entries[0];
    expect(restored?.report.requests.successful).toBeNull();

    const result = saveRecent(restored!.report, "2026-12-21T13:00:00.000Z");
    expect(result.saved).toBe(true);

    const raw = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    expect(raw.entries).toHaveLength(1);
    expect(raw.entries[0].savedAt).toBe("2026-12-21T13:00:00.000Z");
    expect(raw.entries[0].report.requests.successful).toBeNull();
    expect(raw.entries[0].report.requests.failed).toBeNull();

    const reloaded = loadRecent();
    expect(reloaded.problem).toBeNull();
    expect(reloaded.entries).toHaveLength(1);
    expect(reloaded.entries[0]?.savedAt).toBe("2026-12-21T13:00:00.000Z");
    expect(reloaded.entries[0]?.report.requests.failed).toBeNull();
    expect(renderMarkdown(reloaded.entries[0]!.report)).toMatch(/outcome counts.*unavailable/i);
  });

  it("keeps a legacy neighbor when a different investigation is saved", () => {
    saveRecent(makeNumberedReport(1), "2026-12-21T12:00:00.000Z");
    const payload = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    const report = payload.entries[0].report;
    delete report.dataOrigin;
    delete report.requests.successful;
    delete report.requests.notModified;
    delete report.requests.failed;
    delete report.requests.lastResponseAt;
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));

    expect(saveRecent(makeNumberedReport(2), "2026-12-21T13:00:00.000Z").saved).toBe(true);
    const raw = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    expect(raw.entries).toHaveLength(2);

    const reloaded = loadRecent();
    expect(reloaded.problem).toBeNull();
    expect(reloaded.entries.map((entry) => entry.number).sort()).toEqual([1, 2]);

    expect(saveRecent(makeNumberedReport(3), "2026-12-21T14:00:00.000Z").saved).toBe(true);
    expect(
      loadRecent()
        .entries.map((entry) => entry.number)
        .sort(),
    ).toEqual([1, 2, 3]);
  });

  it("accepts explicit null outcome counts and rejects malformed ones", () => {
    saveRecent(makeNumberedReport(1), "2026-12-21T12:00:00.000Z");
    const payload = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    const requests = payload.entries[0].report.requests;
    requests.successful = null;
    requests.notModified = null;
    requests.failed = null;
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));
    expect(loadRecent().entries).toHaveLength(1);

    payload.entries[0].report.requests.successful = "many";
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));
    expect(loadRecent().entries).toHaveLength(0);
  });

  it("drops an entry with an unsupported data origin", () => {
    saveRecent(makeNumberedReport(1), "2026-12-21T12:00:00.000Z");
    const payload = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    payload.entries[0].report.dataOrigin = "made-up";
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(payload));
    expect(loadRecent().entries).toHaveLength(0);
    expect(loadRecent().problem).toBe("dropped");
  });

  it("refuses a report larger than the 100 KB cap", () => {
    const huge = makeReport({
      relatedPullRequests: Array.from({ length: 10 }, (_, index) =>
        makeRelated({ number: index + 1, title: "x".repeat(19 * 1024) }),
      ),
    });
    const result = saveRecent(huge, "2026-12-21T12:00:00.000Z");
    expect(result.saved).toBe(false);
    expect(result.reason).toBe("oversized");
    expect(loadRecent().entries).toHaveLength(0);
  });

  it("reports quota failures without throwing", () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError");
    });
    const result = saveRecent(makeReport(), "2026-12-21T12:00:00.000Z");
    expect(result.saved).toBe(false);
    expect(result.reason).toBe("quota");
    spy.mockRestore();
  });

  it("reports unavailable storage without throwing", () => {
    const descriptor = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new Error("denied");
      },
    });
    expect(loadRecent().problem).toBe("unavailable");
    expect(saveRecent(makeReport(), "2026-12-21T12:00:00.000Z").reason).toBe("unavailable");
    if (descriptor) Object.defineProperty(window, "localStorage", descriptor);
  });

  it("clears only its own key", () => {
    window.localStorage.setItem("unrelated", "keep me");
    saveRecent(makeReport(), "2026-12-21T12:00:00.000Z");
    expect(clearRecent()).toBe(true);
    expect(window.localStorage.getItem(RECENT_KEY)).toBeNull();
    expect(window.localStorage.getItem("unrelated")).toBe("keep me");
  });
});
