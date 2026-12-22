import { renderMarkdown, type HistoryEntry } from "@issuelore/engine";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ReportView } from "../src/components/Report";
import { ErrorView } from "../src/components/States";
import {
  makeRelated,
  makeReport,
  makeReportFor,
  makeScope,
  makeTextSearch,
} from "./helpers/report";

function setClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
}

function history(count: number): HistoryEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    at: `2026-01-${String((index % 28) + 1).padStart(2, "0")}T00:00:00Z`,
    kind: "comment" as const,
    summary: `Event ${index + 1}`,
    actor: "maintainer",
    url: null,
  }));
}

describe("report view", () => {
  it("separates lifecycle from change type and groups closed attempts", () => {
    const report = makeReport({
      relatedPullRequests: [
        makeRelated({ number: 1, lifecycle: "merged", relevance: "implementation" }),
        makeRelated({ number: 2, lifecycle: "closed_unmerged", relevance: "implementation" }),
        makeRelated({ number: 3, lifecycle: "open", relevance: "documentation" }),
        makeRelated({ number: 4, lifecycle: "unknown", relevance: "uncertain" }),
      ],
    });
    render(<ReportView report={report} />);
    expect(screen.getByRole("heading", { name: "Merged work" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Closed attempts" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Documentation and meta" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Uncertain" })).toBeInTheDocument();
    expect(screen.getAllByText("Merged").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Implementation").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Closed unmerged").length).toBeGreaterThan(0);
  });

  it("counts only open or draft implementations as open work and keeps merged separate", () => {
    const report = makeReport({
      relatedPullRequests: [
        makeRelated({ number: 1, lifecycle: "merged", relevance: "implementation" }),
        makeRelated({ number: 2, lifecycle: "open", relevance: "implementation" }),
        makeRelated({ number: 3, lifecycle: "draft", relevance: "mixed" }),
      ],
    });
    render(<ReportView report={report} />);
    const fact = (label: string) =>
      screen.getByText(label, { selector: "dt" }).closest("div")?.querySelector("dd")?.textContent;
    expect(fact("Open implementations")).toBe("2");
    expect(fact("Merged")).toBe("1");
    expect(screen.getByRole("heading", { name: "Open implementations" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Merged work" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Active work" })).not.toBeInTheDocument();
  });

  it("keeps a documentation PR with example code classified as documentation", () => {
    const report = makeReport({
      relatedPullRequests: [
        makeRelated({
          number: 1075,
          title: "docs: show how to limit decoded image size",
          relevance: "documentation",
          relevanceReason:
            "Documentation only, including any embedded code examples (0 source, 3 documentation of 4 files).",
          files: { total: 4, source: 0, docs: 3, tests: 0, meta: 1, other: 0 },
        }),
      ],
    });
    render(<ReportView report={report} />);
    const article = screen.getByRole("article");
    expect(within(article).getByText("Documentation")).toBeInTheDocument();
    expect(within(article).queryByText("Implementation")).not.toBeInTheDocument();
  });

  it("shows the partial-work callout and the merged warning", () => {
    const report = makeReport({
      relatedPullRequests: [makeRelated({ number: 1 })],
      partialSignals: [
        {
          kind: "merged_implementation_on_open_issue",
          message:
            "A merged implementation pull request exists while this issue is open. It may address part of the work. Maintainers decide whether the issue is resolved.",
          pullRequests: ["o/r#1"],
          needsHumanReview: true,
        },
      ],
    });
    render(<ReportView report={report} />);
    expect(screen.getByText(/Possible partial work/)).toBeInTheDocument();
    expect(screen.getByText(/Merged does not mean the issue is fixed/)).toBeInTheDocument();
  });

  it("renders hostile-looking upstream strings as inert text", () => {
    const report = makeReportFor('<img src=x onerror="alert(1)">', {
      relatedPullRequests: [makeRelated({ number: 1, title: "<script>alert(1)</script>" })],
    });
    render(<ReportView report={report} />);
    expect(
      screen.getByRole("heading", { level: 1, name: '<img src=x onerror="alert(1)">' }),
    ).toBeInTheDocument();
    expect(screen.getByText("<script>alert(1)</script>")).toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector("script")).toBeNull();
  });

  it("never links to an unsafe destination", () => {
    const report = makeReport({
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
    });
    render(<ReportView report={report} />);
    expect(screen.getAllByText("CONTRIBUTING.md").length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: /CONTRIBUTING\.md/ })).not.toBeInTheDocument();
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
  });

  it("distinguishes unavailable metadata from a verified absence", () => {
    render(
      <ReportView
        report={makeReport({
          resources: {
            contributing: null,
            pullRequestTemplate: null,
            documentedCommands: [],
            status: {
              communityProfile: "unavailable",
              contributing: "unavailable",
              pullRequestTemplate: "not_found",
            },
          },
        })}
      />,
    );
    expect(
      screen.getByText(/Could not be checked: repository metadata was unavailable/),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/community profile did not list/i)).toHaveLength(1);
  });

  it("shows a file limitation at the pull request and in the limitations list", () => {
    const report = makeReport({
      relatedPullRequests: [
        makeRelated({
          number: 1,
          files: null,
          relevance: "uncertain",
          relevanceReason: "Pull request details were unavailable.",
        }),
      ],
      limitations: [
        { code: "files_unavailable", message: "Changed files could not be read.", scope: "o/r#1" },
      ],
      status: "partial",
    });
    render(<ReportView report={report} />);
    expect(screen.getByText("files not read")).toBeInTheDocument();
    expect(screen.getByText(/Changed files could not be read/)).toBeInTheDocument();
  });

  it("previews a large group and expands it on request", async () => {
    const user = userEvent.setup();
    const report = makeReport({
      relatedPullRequests: Array.from({ length: 10 }, (_, index) =>
        makeRelated({ number: index + 1, lifecycle: "unknown", relevance: "uncertain" }),
      ),
    });
    render(<ReportView report={report} />);
    expect(screen.getAllByRole("article")).toHaveLength(6);
    await user.click(screen.getByRole("button", { name: "Show 4 more" }));
    expect(screen.getAllByRole("article")).toHaveLength(10);
    await user.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(screen.getAllByRole("article")).toHaveLength(6);
  });

  it("expands the condensed history", async () => {
    const user = userEvent.setup();
    render(<ReportView report={makeReport({ history: history(20) })} />);
    const section = screen.getByRole("heading", { name: "History" }).closest("section");
    if (!section) throw new Error("no history section");
    expect(within(section).getAllByRole("listitem")).toHaveLength(12);
    await user.click(within(section).getByRole("button", { name: "Show all 20" }));
    expect(within(section).getAllByRole("listitem")).toHaveLength(20);
  });

  it("confirms a successful Markdown copy", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => undefined);
    setClipboard(writeText);
    render(<ReportView report={makeReport()} />);
    await user.click(screen.getByRole("button", { name: "Copy Markdown" }));
    expect(writeText).toHaveBeenCalledOnce();
    expect(await screen.findByText("Copied.")).toBeInTheDocument();
  });

  it("offers a selectable fallback when the clipboard is denied", async () => {
    const user = userEvent.setup();
    setClipboard(async () => {
      throw new Error("denied");
    });
    render(<ReportView report={makeReport()} />);
    await user.click(screen.getByRole("button", { name: "Copy Markdown" }));
    const textarea = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
    expect(textarea.value).toContain("# Issue investigation: o/r#1");
    expect(textarea.selectionEnd).toBe(textarea.value.length);
  });

  it("marks a cached report and offers refresh", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();
    render(
      <ReportView
        report={makeReport()}
        cachedAt="2026-12-21T11:00:00.000Z"
        onRefresh={onRefresh}
      />,
    );
    expect(screen.getByText(/Saved report from/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Run again" }));
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  it("labels a zero-request cached report honestly and offers Run again", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();
    const report = makeReport({
      dataOrigin: "cache",
      requests: {
        total: 0,
        core: 0,
        search: 0,
        byPurpose: {},
        retries: 0,
        redirects: 0,
        conditional: 0,
        cacheHits: 12,
        successful: 0,
        notModified: 0,
        failed: 0,
        lastResponseAt: null,
      },
    });
    render(
      <ReportView report={report} cachedAt="2026-12-21T11:00:00.000Z" onRefresh={onRefresh} />,
    );
    expect(screen.getByText(/no GitHub request was made/i)).toBeInTheDocument();
    expect(screen.getByText(/not re-verified/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Run again" }));
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  it("does not imply a mixed report was entirely re-checked", () => {
    const report = makeReport({
      dataOrigin: "mixed",
      requests: {
        total: 5,
        core: 4,
        search: 1,
        byPurpose: { repo: 1 },
        retries: 0,
        redirects: 0,
        conditional: 0,
        cacheHits: 7,
        successful: 3,
        notModified: 1,
        failed: 1,
        lastResponseAt: "2026-12-21T12:00:02.000Z",
      },
    });
    render(<ReportView report={report} />);
    expect(screen.getByText(/Not every section was re-checked/i)).toBeInTheDocument();
  });

  it("ties the partial statement to the final status, not to failed attempt counts", () => {
    const recovered = makeReport({
      status: "complete",
      requests: {
        total: 2,
        core: 2,
        search: 0,
        byPurpose: {},
        retries: 1,
        redirects: 0,
        conditional: 0,
        cacheHits: 0,
        successful: 1,
        notModified: 0,
        failed: 1,
        lastResponseAt: "2026-12-21T12:00:01.000Z",
      },
    });
    const { unmount } = render(<ReportView report={recovered} />);
    expect(screen.getByText(/1 request attempt failed/i)).toBeInTheDocument();
    expect(screen.queryByText(/report is partial/i)).not.toBeInTheDocument();
    expect(renderMarkdown(recovered)).not.toMatch(/report is partial/i);
    unmount();

    const capped = makeReport({
      status: "partial",
      requests: { ...recovered.requests, total: 2, successful: 2, failed: 0, retries: 0 },
      limitations: [{ code: "timeline_truncated", message: "Timeline capped.", scope: "timeline" }],
    });
    render(<ReportView report={capped} />);
    expect(screen.getByText(/report is partial/i)).toBeInTheDocument();
    expect(renderMarkdown(capped)).toMatch(/report is partial/i);
  });

  it("describes a community-profile miss without implying the whole branch was searched", () => {
    render(<ReportView report={makeReport()} />);
    expect(screen.getAllByText(/community profile did not list/i)).toHaveLength(3);
    expect(screen.getAllByText(/package-specific instructions may exist/i)).toHaveLength(3);
    expect(screen.queryByText(/Not found in the default branch/)).not.toBeInTheDocument();
  });

  it("uses the same resource scope wording in Markdown", () => {
    const markdown = renderMarkdown(makeReport());
    expect(markdown).toContain("community profile did not list");
    expect(markdown).toMatch(/package-specific instructions may exist/i);
    expect(markdown).not.toContain("not found in the default branch");
  });

  it("scopes an empty related list without claiming the issue is free", () => {
    render(<ReportView report={makeReport()} />);
    expect(
      screen.getByText(/No cross-referenced pull request was found in the 12 timeline events/),
    ).toBeInTheDocument();
    expect(screen.getByText(/This does not prove nobody is working on it/)).toBeInTheDocument();
    expect(screen.queryByText(/unclaimed/i)).not.toBeInTheDocument();
  });

  it("offers validated search and CONTRIBUTING links in the empty state", async () => {
    const user = userEvent.setup();
    const onSearchText = vi.fn();
    render(
      <ReportView
        report={makeReport({
          resources: {
            contributing: {
              label: "CONTRIBUTING",
              path: "CONTRIBUTING.md",
              url: "https://github.com/o/r/blob/main/CONTRIBUTING.md",
            },
            pullRequestTemplate: null,
            documentedCommands: [],
            status: {
              communityProfile: "found",
              contributing: "found",
              pullRequestTemplate: "not_found",
            },
          },
        })}
        onSearchText={onSearchText}
      />,
    );
    expect(screen.getByText(/Text search was not run/)).toBeInTheDocument();
    expect(screen.getAllByText(/cached result uses no request/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/retries can use more/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/costs one search request/)).toBeNull();
    expect(screen.getByRole("link", { name: /Search pull requests on GitHub/ })).toHaveAttribute(
      "href",
      expect.stringContaining("https://github.com/o/r/pulls?q="),
    );
    const contributingLinks = screen.getAllByRole("link", { name: /CONTRIBUTING.md/ });
    expect(contributingLinks.length).toBeGreaterThan(0);
    expect(contributingLinks[0]).toHaveAttribute(
      "href",
      "https://github.com/o/r/blob/main/CONTRIBUTING.md",
    );
    await user.click(screen.getByRole("button", { name: "Search pull request text" }));
    expect(onSearchText).toHaveBeenCalledOnce();
  });

  it("disables the search action while it is running", () => {
    render(<ReportView report={makeReport()} onSearchText={() => {}} searching />);
    expect(screen.getByRole("button", { name: /Searching pull request text/ })).toBeDisabled();
  });

  it.each([
    ["no_hits" as const, /found no additional pull request/],
    ["unavailable" as const, /Text search was unavailable/],
    ["not_eligible" as const, /timeline was not complete/],
    ["not_recorded" as const, /not recorded in this saved report/],
  ])("distinguishes the %s text-search state", (status, text) => {
    render(
      <ReportView
        report={makeReport({ scope: makeScope({ textSearch: makeTextSearch(status) }) })}
      />,
    );
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Run the optional text search/ })).toBeNull();
  });

  it("does not guess a CONTRIBUTING location when the profile has none", () => {
    render(<ReportView report={makeReport()} />);
    expect(screen.queryByRole("link", { name: /CONTRIBUTING/ })).not.toBeInTheDocument();
    expect(screen.getAllByText(/community profile did not list/i).length).toBeGreaterThan(0);
  });

  it("groups text-only matches separately with their quoted excerpt", () => {
    const textual = makeRelated({
      number: 9,
      relationship: "textual",
      lifecycle: "unknown",
      relevance: "uncertain",
      lifecycleReason: "Search results do not carry a reliable lifecycle.",
      relevanceReason: "Found by text search only; files were not read.",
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
    render(
      <ReportView
        report={makeReport({ relatedPullRequests: [makeRelated({ number: 10 }), textual] })}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "Found by text search, not linked" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/This mentions #1 and not #10/)).toBeInTheDocument();
    const fact = (label: string) =>
      screen.getByText(label, { selector: "dt" }).closest("div")?.querySelector("dd")?.textContent;
    expect(fact("Merged")).toBe("1");
    expect(fact("Text matches")).toBe("1");
  });

  it("renders a hostile excerpt as inert text and handles a missing excerpt honestly", () => {
    const hostile = makeRelated({
      number: 9,
      relationship: "textual",
      lifecycle: "unknown",
      relevance: "uncertain",
      files: null,
      evidence: [
        {
          claim: "Found by text search; not linked from the timeline.",
          tier: "E3",
          refs: [
            {
              kind: "quote",
              url: "https://github.com/o/r/pull/9",
              quote: '<img src=x onerror="alert(1)"> #1',
            },
          ],
        },
      ],
    });
    const missing = makeRelated({
      number: 8,
      relationship: "textual",
      lifecycle: "unknown",
      relevance: "uncertain",
      files: null,
      evidence: [
        {
          claim:
            "Found by text search; not linked from the timeline. No matching excerpt was available.",
          tier: "E3",
          refs: [{ kind: "quote", url: "https://github.com/o/r/pull/8" }],
        },
      ],
    });
    render(<ReportView report={makeReport({ relatedPullRequests: [hostile, missing] })} />);
    expect(screen.getByText(/img src=x onerror/)).toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getByText(/No matching excerpt was available/)).toBeInTheDocument();
  });

  it("keeps resource, remaining, limit and reset after a zero-quota stop", () => {
    render(
      <ErrorView
        error={{
          kind: "rate_limited",
          title: "The anonymous API limit is reached",
          message: "The limit resets later.",
          hint: null,
          retryable: true,
        }}
        rateLimits={[
          {
            resource: "core",
            limit: 60,
            remaining: 0,
            used: 60,
            resetAt: "2026-12-21T13:00:00Z",
            observedAt: "2026-12-21T12:00:00Z",
          },
          {
            resource: "search",
            limit: 10,
            remaining: null,
            used: null,
            resetAt: null,
            observedAt: "2026-12-21T12:00:00Z",
          },
        ]}
        onRetry={() => {}}
        onReset={() => {}}
      />,
    );
    const core = screen.getByText(/core/).closest("li");
    expect(core).toHaveTextContent("0 of 60");
    expect(core).toHaveTextContent(/resets/);
    const search = screen.getByText(/search/).closest("li");
    expect(search).toHaveTextContent(/remaining unknown/);
    expect(search).toHaveTextContent(/reset unknown/);
  });

  it("shows the quota reset in a partial report and keeps zero distinct from unknown", () => {
    render(
      <ReportView
        report={makeReport({
          rateLimit: [
            {
              resource: "core",
              limit: 60,
              remaining: 0,
              used: 60,
              resetAt: "2026-12-21T13:00:00Z",
              observedAt: "2026-12-21T12:00:00Z",
            },
          ],
        })}
      />,
    );
    const fact = (label: string) =>
      screen.getByText(label, { selector: "dt" }).closest("div")?.querySelector("dd")?.textContent;
    expect(fact("Quota left")).toContain("0/60");
    expect(fact("Quota left")).toContain("resets");
  });

  it("focuses the report heading once per investigation and never steals focus on rerender", () => {
    const { rerender } = render(<ReportView report={makeReport()} />);
    const heading = screen.getByRole("heading", { level: 1 });
    expect(document.activeElement).toBe(heading);

    const button = screen.getByRole("button", { name: "Copy Markdown" });
    button.focus();
    rerender(<ReportView report={makeReport({ relatedPullRequests: [makeRelated()] })} />);
    expect(document.activeElement).toBe(button);

    rerender(
      <ReportView report={makeReport({ investigationId: "another", relatedPullRequests: [] })} />,
    );
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  });

  it("offers an explicit issue action for a PR body mention and shows the PR state and link", async () => {
    const user = userEvent.setup();
    const onInvestigateIssue = vi.fn();
    render(
      <ReportView
        report={makeReport({
          subjectKind: "pull_request",
          issue: {
            ref: { owner: "o", repo: "r", number: 5 },
            title: "A pull request",
            state: "open",
            stateReason: null,
            labels: [],
            author: "contributor",
            authorAssociation: "CONTRIBUTOR",
            createdAt: "2025-01-01T00:00:00Z",
            updatedAt: "2026-12-01T00:00:00Z",
            closedAt: null,
            comments: 0,
            htmlUrl: "https://github.com/o/r/pull/5",
            locked: false,
            isPullRequest: true,
            mentionedIssues: [3912, 42],
          },
        })}
        onInvestigateIssue={onInvestigateIssue}
      />,
    );
    expect(screen.getByText(/State: open/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open the pull request on GitHub/ })).toHaveAttribute(
      "href",
      "https://github.com/o/r/pull/5",
    );
    await user.click(screen.getByRole("button", { name: "Investigate #3912" }));
    expect(onInvestigateIssue).toHaveBeenCalledWith(3912);
  });

  it("shows no issue action when a PR mentions nothing", () => {
    render(
      <ReportView
        report={makeReport({
          subjectKind: "pull_request",
          issue: {
            ref: { owner: "o", repo: "r", number: 5 },
            title: "A pull request",
            state: "closed",
            stateReason: null,
            labels: [],
            author: null,
            authorAssociation: null,
            createdAt: "2025-01-01T00:00:00Z",
            updatedAt: "2026-12-01T00:00:00Z",
            closedAt: null,
            comments: 0,
            htmlUrl: "https://github.com/o/r/pull/5",
            locked: false,
            isPullRequest: true,
            mentionedIssues: [],
          },
        })}
      />,
    );
    expect(screen.queryByRole("button", { name: /Investigate #/ })).toBeNull();
  });
});
