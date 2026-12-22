import { InputError } from "@issuelore/engine";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { IssueForm } from "./components/IssueForm";
import { Mark } from "./components/Mark";
import { ReportView } from "./components/Report";
import { Stages } from "./components/Stages";
import { ErrorView, RecentList } from "./components/States";
import { useInvestigation } from "./hooks/useInvestigation";
import { issueUrlFor, readIssueParam, useUrlState } from "./hooks/useUrlState";
import { useRecentInvestigations } from "./hooks/useRecentInvestigations";
import { createBrowserController, type InvestigationController } from "./lib/controller";
import { normalizeInput } from "./lib/input";
import type { RecentEntry } from "./lib/recent-store";

export type AppProps = {
  controller?: InvestigationController;
};

export function App({ controller }: AppProps = {}) {
  const activeController = useMemo(() => controller ?? createBrowserController(), [controller]);
  const { state, start, cancel, reset, showCached, searchText, searching } =
    useInvestigation(activeController);
  const recent = useRecentInvestigations();
  const { record } = recent;
  const [input, setInput] = useState(() => readIssueParam(window.location.search) ?? "");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [exampleActive, setExampleActive] = useState(false);

  const navigate = useCallback(
    (issue: string | null) => {
      setExampleActive(false);
      if (!issue) {
        setInput("");
        setFieldError(null);
        reset();
        return;
      }
      try {
        const normalized = normalizeInput(issue);
        setInput(normalized.canonical);
        setFieldError(null);
        if (normalized.canonical !== issue) {
          window.history.replaceState(
            {},
            "",
            issueUrlFor(normalized.canonical, window.location.pathname),
          );
        }
        start(normalized.canonical);
      } catch (error) {
        setInput(issue);
        setFieldError(
          error instanceof InputError ? error.message : "That input cannot be investigated.",
        );
        window.history.replaceState({}, "", window.location.pathname);
        reset();
      }
    },
    [start, reset],
  );

  const { push } = useUrlState(navigate);

  const submit = useCallback(() => {
    const value = input.trim();
    if (!value) {
      setFieldError("Enter a GitHub issue URL.");
      return;
    }
    let normalized;
    try {
      normalized = normalizeInput(value);
    } catch (error) {
      setFieldError(
        error instanceof InputError ? error.message : "That input cannot be investigated.",
      );
      return;
    }
    setFieldError(null);
    if (state.phase === "loading" && state.input === normalized.canonical) return;
    push(normalized.canonical);
    start(normalized.canonical);
  }, [input, push, start, state]);

  useEffect(() => {
    if (state.phase === "report" && state.origin === "live") record(state.report);
  }, [state, record]);

  const initial = useRef(readIssueParam(window.location.search));
  useEffect(() => {
    const issue = initial.current;
    if (!issue) return;
    initial.current = null;
    try {
      const normalized = normalizeInput(issue);
      if (normalized.canonical !== issue) {
        window.history.replaceState(
          {},
          "",
          issueUrlFor(normalized.canonical, window.location.pathname),
        );
      }
      setInput(normalized.canonical);
      start(normalized.canonical);
    } catch (error) {
      setInput(issue);
      setFieldError(
        error instanceof InputError ? error.message : "That input cannot be investigated.",
      );
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [start]);

  useEffect(() => {
    if (state.phase !== "report" || state.report.subjectKind !== "pull_request") return;
    const ref = state.report.issue.ref;
    const current = readIssueParam(window.location.search);
    if (current && current.endsWith(`/issues/${ref.number}`)) {
      window.history.replaceState(
        {},
        "",
        issueUrlFor(
          `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.number}`,
          window.location.pathname,
        ),
      );
    }
  }, [state]);

  const openRecent = (entry: RecentEntry) => {
    setInput(entry.input);
    setFieldError(null);
    setExampleActive(false);
    push(entry.input);
    showCached(entry);
  };

  const refreshRecent = (entry: RecentEntry) => {
    setInput(entry.input);
    setFieldError(null);
    setExampleActive(false);
    push(entry.input);
    start(entry.input);
  };

  const useExample = () => {
    setInput("simolus3/drift#3912");
    setExampleActive(true);
    setFieldError(null);
    document.getElementById("issue-input")?.focus();
  };

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="app-header">
        <div className="header-inner">
          <p className="brand">
            <Mark />
            <span className="wordmark">issuelore</span>
          </p>
          <p className="header-note">anonymous · no token</p>
        </div>
      </header>
      <main id="main" className="app-main">
        <div className={state.phase === "idle" ? "landing" : "workspace"}>
          {state.phase === "idle" ? (
            <div className="hero">
              <h1 className="hero-title">See what has already been tried.</h1>
              <p className="hero-lede">
                Paste a public GitHub issue URL. Get its pull requests, attempts and contribution
                rules in one evidence-linked report.
              </p>
            </div>
          ) : null}

          <IssueForm
            value={input}
            onChange={(value) => {
              setInput(value);
              setExampleActive(false);
            }}
            onSubmit={submit}
            error={fieldError}
            busy={state.phase === "loading"}
            exampleActive={exampleActive}
            onUseExample={useExample}
          />

          {state.phase === "idle" ? (
            <RecentList
              entries={recent.entries}
              problem={recent.problem}
              notice={recent.notice}
              onOpen={openRecent}
              onRefresh={refreshRecent}
              onClear={recent.clear}
            />
          ) : null}

          {state.phase === "loading" ? (
            <Stages
              input={state.input}
              progress={state.progress}
              rateLimits={state.rateLimits}
              onCancel={cancel}
            />
          ) : null}

          {state.phase === "report" ? (
            <ReportView
              report={state.report}
              cachedAt={state.origin === "cached" ? state.savedAt : null}
              onRefresh={() => start(state.input)}
              onReset={reset}
              onSearchText={searchText}
              searching={searching}
              onInvestigateIssue={(number) => {
                const issue = `https://github.com/${state.report.issue.ref.owner}/${state.report.issue.ref.repo}/issues/${number}`;
                setInput(issue);
                setExampleActive(false);
                setFieldError(null);
                push(issue);
                start(issue);
              }}
            />
          ) : null}

          {state.phase === "error" ? (
            <ErrorView
              error={state.error}
              rateLimits={state.rateLimits}
              onRetry={() => start(state.input)}
              onReset={() => {
                reset();
                setInput("");
                push(null);
              }}
            />
          ) : null}
        </div>
      </main>
      <footer className="app-footer">
        <p>Public data from GitHub. No account, token or server. Not affiliated with GitHub.</p>
      </footer>
    </div>
  );
}
