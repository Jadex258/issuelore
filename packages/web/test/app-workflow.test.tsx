import { AbortError, GithubError, type InvestigationReport } from "@issuelore/engine";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";

import { App } from "../src/App";
import type { InvestigationController, InvestigationRun, SearchRun } from "../src/lib/controller";
import { RECENT_KEY } from "../src/lib/recent-store";
import {
  makeIssue,
  makeNumberedReport,
  makeRelated,
  makeReport,
  makeReportFor,
  makeScope,
  makeTextSearch,
} from "./helpers/report";

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

type QueueItem = {
  input: string;
  run: InvestigationRun;
  pending: Deferred<InvestigationReport>;
};

function queuedController() {
  const queue: QueueItem[] = [];
  const searches: {
    report: InvestigationReport;
    run: SearchRun;
    pending: Deferred<InvestigationReport>;
  }[] = [];
  const controller: InvestigationController = {
    investigate(input, run) {
      const pending = deferred<InvestigationReport>();
      queue.push({ input, run, pending });
      run.signal.addEventListener("abort", () => pending.reject(new AbortError()));
      return pending.promise;
    },
    searchText(report, run) {
      const pending = deferred<InvestigationReport>();
      searches.push({ report, run, pending });
      run.signal.addEventListener("abort", () => pending.reject(new AbortError()));
      return pending.promise;
    },
    rateLimits: () => [],
  };
  return { controller, queue, searches };
}

async function settle(item: QueueItem, report: InvestigationReport) {
  await act(async () => {
    item.pending.resolve(report);
    await item.pending.promise.catch(() => undefined);
  });
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState({}, "", "/");
});

describe("investigation workflow", () => {
  it("shows the landing state with an immediately visible input", () => {
    const { controller } = queuedController();
    render(<App controller={controller} />);
    expect(
      screen.getByRole("heading", { level: 1, name: "See what has already been tried." }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Public GitHub issue URL/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Investigate" })).toBeVisible();
    expect(screen.getByText(/Recent investigations/)).toBeInTheDocument();
  });

  it("fills the example without spending any request", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    await user.click(screen.getByRole("button", { name: "simolus3/drift#3912" }));
    expect(screen.getByLabelText(/Public GitHub issue URL/)).toHaveValue("simolus3/drift#3912");
    expect(screen.getByText(/Example filled in/)).toBeInTheDocument();
    expect(queue).toHaveLength(0);
  });

  it("rejects invalid input inline without calling the controller", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    const input = screen.getByLabelText(/Public GitHub issue URL/);
    await user.type(input, "not a github url");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(queue).toHaveLength(0);
  });

  it("moves through the stages and renders the report", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    await user.type(
      screen.getByLabelText(/Public GitHub issue URL/),
      "https://github.com/o/r/issues/1",
    );
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    expect(await screen.findByText("Read the timeline")).toBeInTheDocument();

    const item = queue[0];
    expect(item).toBeDefined();
    if (!item) return;
    act(() => item.run.onProgress({ stage: "resolve", status: "completed" }));
    expect(screen.getByText("done")).toBeInTheDocument();

    await settle(item, makeReportFor("A resolved title", { relatedPullRequests: [makeRelated()] }));
    expect(
      await screen.findByRole("heading", { level: 1, name: "A resolved title" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Merged does not mean the issue is fixed/)).toBeInTheDocument();
  });

  it("does not duplicate a submission for the same issue while loading", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    await user.type(screen.getByLabelText(/Public GitHub issue URL/), "o/r#1");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    await user.click(screen.getByRole("button", { name: "Investigating…" }));
    expect(queue).toHaveLength(1);
  });

  it("cancels quietly and aborts the request", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    await user.type(screen.getByLabelText(/Public GitHub issue URL/), "o/r#1");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(queue[0]?.run.signal.aborted).toBe(true);
    expect(
      screen.getByRole("heading", { level: 1, name: "See what has already been tried." }),
    ).toBeInTheDocument();
  });

  it("ignores a slow result after a newer issue was submitted", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    const input = screen.getByLabelText(/Public GitHub issue URL/);
    await user.type(input, "o/r#1");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    await user.clear(input);
    await user.type(input, "o/r#2");
    await user.click(screen.getByRole("button", { name: "Investigating…" }));

    const first = queue[0];
    const second = queue[1];
    expect(first && second).toBeTruthy();
    if (!first || !second) return;
    await settle(first, makeReportFor("Stale A"));
    expect(screen.queryByText("Stale A")).not.toBeInTheDocument();
    await settle(second, makeReportFor("Fresh B"));
    expect(await screen.findByRole("heading", { level: 1, name: "Fresh B" })).toBeInTheDocument();
  });

  it("explains a pull request input instead of investigating it as an issue", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    await user.type(
      screen.getByLabelText(/Public GitHub issue URL/),
      "https://github.com/o/r/pull/5",
    );
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    const item = queue[0];
    if (!item) return;
    await settle(item, makeReport({ subjectKind: "pull_request" }));
    expect(await screen.findByText(/is a pull request, not an issue/)).toBeInTheDocument();
  });

  it("shows an error with retry and keeps the input editable", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    await user.type(screen.getByLabelText(/Public GitHub issue URL/), "o/r#1");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    const item = queue[0];
    if (!item) return;
    await act(async () => {
      item.pending.reject(
        new GithubError("rate_limited", "limit", { resetAt: "2026-12-21T13:00:00Z" }),
      );
      await item.pending.promise.catch(() => undefined);
    });
    expect(await screen.findByRole("heading", { level: 1, name: /API limit/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(queue).toHaveLength(2);
  });

  it("opens a saved investigation without rerunning it, then refreshes explicitly", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    await user.type(screen.getByLabelText(/Public GitHub issue URL/), "o/r#1");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    const item = queue[0];
    if (!item) return;
    await settle(item, makeReportFor("Saved title"));

    await user.click(screen.getByRole("button", { name: "Start over" }));
    expect(screen.getByText("Saved title")).toBeInTheDocument();
    expect(window.localStorage.getItem(RECENT_KEY)).toBeTruthy();

    await user.click(screen.getByText("Saved title"));
    expect(screen.getByRole("heading", { level: 1, name: "Saved title" })).toBeInTheDocument();
    expect(screen.getByText(/Saved report from/)).toBeInTheDocument();
    expect(queue).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Run again" }));
    expect(queue).toHaveLength(2);
  });

  it("routes and persists only the normalized public identity", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    const input = screen.getByLabelText(/Public GitHub issue URL/);
    await user.type(input, "https://github.com/o/r/issues/1?secret=MARKER#MARKER-FRAGMENT");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    expect(window.location.search).not.toContain("MARKER");
    expect(queue[0]?.input).toBe("https://github.com/o/r/issues/1");
    const item = queue[0];
    if (!item) return;
    await settle(item, makeReportFor("A"));
    const stored = window.localStorage.getItem(RECENT_KEY) ?? "";
    expect(stored).not.toContain("MARKER");
    expect(JSON.parse(stored).entries[0].report.input.original).toBe(
      "https://github.com/o/r/issues/1",
    );
  });

  it("treats equivalent URL and shorthand submissions as one in-flight investigation", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    const input = screen.getByLabelText(/Public GitHub issue URL/);
    await user.type(input, "https://github.com/o/r/issues/1");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    await user.clear(input);
    await user.type(input, "o/r#1");
    await user.keyboard("{Enter}");
    expect(queue).toHaveLength(1);
  });

  it("starts automatically from an explicit issue parameter", async () => {
    window.history.replaceState({}, "", `/?issue=${encodeURIComponent("o/r#7")}`);
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    await waitFor(() => expect(queue).toHaveLength(1));
    expect(queue[0]?.input).toBe("https://github.com/o/r/issues/7");
  });

  it("reacts to back and forward navigation", async () => {
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    window.history.replaceState({}, "", `/?issue=${encodeURIComponent("o/r#8")}`);
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() => expect(queue).toHaveLength(1));
    expect(queue[0]?.input).toBe("https://github.com/o/r/issues/8");
  });

  it("normalizes an incoming query route and removes marker text", async () => {
    window.history.replaceState(
      {},
      "",
      `/?issue=${encodeURIComponent("https://github.com/o/r/issues/1?secret=MARKER#MARKER-FRAGMENT")}`,
    );
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    await waitFor(() => expect(queue).toHaveLength(1));
    expect(queue[0]?.input).toBe("https://github.com/o/r/issues/1");
    expect(window.location.search).not.toContain("MARKER");
  });

  it("never persists or investigates invalid route input", async () => {
    window.history.replaceState({}, "", `/?issue=${encodeURIComponent("not a repository url")}`);
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    await waitFor(() => expect(window.location.search).toBe(""));
    expect(queue).toHaveLength(0);
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("copies Markdown from a restored entry without a live refresh", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    await user.type(screen.getByLabelText(/Public GitHub issue URL/), "o/r#1");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    const item = queue[0];
    if (!item) return;
    await settle(item, makeReportFor("Restored title"));
    await user.click(screen.getByRole("button", { name: "Start over" }));
    await user.click(screen.getByText("Restored title"));
    expect(queue).toHaveLength(1);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async () => {
          throw new Error("denied");
        },
      },
    });
    await user.click(screen.getByRole("button", { name: "Copy Markdown" }));
    const fallback = (await screen.findByDisplayValue(
      /# Issue investigation: o\/r#1/,
    )) as HTMLTextAreaElement;
    expect(fallback.value).toContain("# Issue investigation: o/r#1");
  });

  it("saves a newer report after restoring older entries", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    for (const [index, value] of ["o/r#1", "o/r#2"].entries()) {
      await user.clear(screen.getByLabelText(/Public GitHub issue URL/));
      await user.type(screen.getByLabelText(/Public GitHub issue URL/), value);
      await user.click(screen.getByRole("button", { name: "Investigate" }));
      const item = queue[index];
      if (item) await settle(item, makeNumberedReport(index + 1, `Report ${index + 1}`));
    }
    const stored = JSON.parse(window.localStorage.getItem(RECENT_KEY) ?? "{}");
    expect(stored.entries).toHaveLength(2);
  });

  it("never offers a token field", () => {
    const { controller } = queuedController();
    render(<App controller={controller} />);
    expect(screen.queryByLabelText(/token/i)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/token/i)).not.toBeInTheDocument();
  });

  it("runs the optional text search only from the disclosed action", async () => {
    const user = userEvent.setup();
    const { controller, queue, searches } = queuedController();
    render(<App controller={controller} />);
    await user.type(screen.getByLabelText(/Public GitHub issue URL/), "o/r#1");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    const item = queue[0];
    if (!item) return;
    await settle(
      item,
      makeReport({ scope: makeScope({ textSearch: makeTextSearch("not_requested") }) }),
    );
    expect(queue).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Search pull request text" }));
    expect(queue).toHaveLength(1);
    expect(searches).toHaveLength(1);
    const search = searches[0];
    if (!search) return;
    await act(async () => {
      search.pending.resolve(
        makeReport({ scope: makeScope({ textSearch: makeTextSearch("no_hits") }) }),
      );
      await search.pending.promise.catch(() => undefined);
    });
    expect(
      screen.getByText(/Text search ran and found no additional pull request/),
    ).toBeInTheDocument();
  });

  it("searches from a restored report without rerunning the investigation", async () => {
    const user = userEvent.setup();
    const { controller, queue, searches } = queuedController();
    render(<App controller={controller} />);
    await user.type(screen.getByLabelText(/Public GitHub issue URL/), "o/r#1");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    const item = queue[0];
    if (!item) return;
    await settle(item, makeReportFor("Saved title"));
    await user.click(screen.getByRole("button", { name: "Start over" }));
    await user.click(screen.getByText("Saved title"));
    await user.click(screen.getByRole("button", { name: "Search pull request text" }));
    expect(queue).toHaveLength(1);
    expect(searches).toHaveLength(1);
    expect(searches[0]?.report.input.canonical).toBe("https://github.com/o/r/issues/1");
  });

  it("aborts and ignores a text search when a newer issue starts", async () => {
    const user = userEvent.setup();
    const { controller, queue, searches } = queuedController();
    render(<App controller={controller} />);
    const input = screen.getByLabelText(/Public GitHub issue URL/);
    await user.type(input, "o/r#1");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    const first = queue[0];
    if (!first) return;
    await settle(first, makeReportFor("First report"));
    await user.click(screen.getByRole("button", { name: "Search pull request text" }));
    expect(searches).toHaveLength(1);
    await user.clear(input);
    await user.type(input, "o/r#2");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    expect(searches[0]?.run.signal.aborted).toBe(true);
    await act(async () => {
      searches[0]?.pending.resolve(makeReportFor("Stale search"));
      await Promise.resolve();
    });
    const second = queue[1];
    if (!second) return;
    await settle(second, makeReportFor("Second report"));
    expect(screen.getByRole("heading", { level: 1, name: "Second report" })).toBeInTheDocument();
    expect(screen.queryByText("Stale search")).toBeNull();
  });

  it("keeps the quota visible after a zero-quota stop", async () => {
    const user = userEvent.setup();
    const controller: InvestigationController = {
      investigate: async () => {
        throw new GithubError("rate_limited", "limit", { resetAt: "2026-12-21T13:00:00Z" });
      },
      searchText: async (report) => report,
      rateLimits: () => [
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
      ],
    };
    render(<App controller={controller} />);
    await user.type(screen.getByLabelText(/Public GitHub issue URL/), "o/r#1");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    const heading = await screen.findByRole("heading", { level: 1, name: /API limit/ });
    expect(document.activeElement).toBe(heading);
    expect(screen.getByText(/0 of 60/)).toBeInTheDocument();
    expect(screen.getByText(/remaining unknown/)).toBeInTheDocument();
  });

  it("moves focus to the report heading on completion and not again on rerender", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    await user.type(screen.getByLabelText(/Public GitHub issue URL/), "o/r#1");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    const item = queue[0];
    if (!item) return;
    await settle(item, makeReportFor("Focused report"));
    const heading = screen.getByRole("heading", { level: 1, name: "Focused report" });
    expect(document.activeElement).toBe(heading);

    await user.click(screen.getByRole("button", { name: "Copy Markdown" }));
    const copy = screen.getByRole("button", { name: "Copy Markdown" });
    copy.focus();
    await user.click(screen.getByRole("button", { name: "Copy Markdown" }));
    expect(document.activeElement).toBe(copy);
    expect(document.activeElement).not.toBe(heading);
  });

  it("focuses the PR report heading and offers a mentioned issue action", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    await user.type(screen.getByLabelText(/Public GitHub issue URL/), "o/r#5");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    const item = queue[0];
    if (!item) return;
    await settle(
      item,
      makeReport({
        subjectKind: "pull_request",
        issue: makeIssue({
          ref: { owner: "o", repo: "r", number: 5 },
          htmlUrl: "https://github.com/o/r/pull/5",
          isPullRequest: true,
          mentionedIssues: [3912],
        }),
      }),
    );
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    await user.click(screen.getByRole("button", { name: "Investigate #3912" }));
    expect(queue).toHaveLength(2);
    expect(queue[1]?.input).toBe("https://github.com/o/r/issues/3912");
  });

  it("keeps focus off a cancelled run and on the newest superseded report", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    const input = screen.getByLabelText(/Public GitHub issue URL/);
    await user.type(input, "o/r#1");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("heading", { level: 1, name: /Issue 1/ })).toBeNull();

    await user.clear(input);
    await user.type(input, "o/r#2");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    await user.clear(input);
    await user.type(input, "o/r#3");
    await user.click(screen.getByRole("button", { name: "Investigating…" }));
    const first = queue[1];
    const second = queue[2];
    if (!first || !second) return;
    await settle(first, makeReportFor("Stale report"));
    await settle(second, makeReportFor("Fresh report"));
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1, name: "Fresh report" }),
    );
  });

  it("focuses a partial report heading", async () => {
    const user = userEvent.setup();
    const { controller, queue } = queuedController();
    render(<App controller={controller} />);
    await user.type(screen.getByLabelText(/Public GitHub issue URL/), "o/r#1");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    const item = queue[0];
    if (!item) return;
    await settle(
      item,
      makeReport({
        status: "partial",
        limitations: [
          { code: "timeline_truncated", message: "Timeline capped.", scope: "timeline" },
        ],
      }),
    );
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { level: 1, name: "Issue title" }),
    );
  });

  it("ignores a stale rate-limited error after a newer run starts", async () => {
    const user = userEvent.setup();
    const pendings: Array<{
      input: string;
      resolve: (report: InvestigationReport) => void;
      reject: (error: unknown) => void;
    }> = [];
    const controller: InvestigationController = {
      investigate(input) {
        return new Promise<InvestigationReport>((resolve, reject) => {
          pendings.push({ input, resolve, reject });
        });
      },
      searchText: async (report) => report,
      rateLimits: () => [],
    };
    render(<App controller={controller} />);
    const input = screen.getByLabelText(/Public GitHub issue URL/);
    await user.type(input, "o/r#1");
    await user.click(screen.getByRole("button", { name: "Investigate" }));
    await user.clear(input);
    await user.type(input, "o/r#2");
    await user.click(screen.getByRole("button", { name: "Investigating…" }));
    const first = pendings[0];
    const second = pendings[1];
    if (!first || !second) return;
    await act(async () => {
      first.reject(new GithubError("rate_limited", "limit", { resetAt: "2026-12-21T13:00:00Z" }));
      await Promise.resolve();
    });
    expect(screen.queryByRole("heading", { level: 1, name: /API limit/ })).toBeNull();
    await act(async () => {
      second.resolve(makeReportFor("Fresh report"));
      await Promise.resolve();
    });
    expect(screen.getByRole("heading", { level: 1, name: "Fresh report" })).toBeInTheDocument();
  });
});
