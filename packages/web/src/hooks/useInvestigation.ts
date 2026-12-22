import { useCallback, useRef, useState } from "react";
import {
  isAbortError,
  type InvestigationReport,
  type ProgressEvent,
  type RateLimitSnapshot,
} from "@issuelore/engine";

import type { InvestigationController } from "../lib/controller";
import { toViewError, type ViewError } from "../lib/errors";
import type { RecentEntry } from "../lib/recent-store";

export type InvestigationState =
  | { phase: "idle" }
  | { phase: "loading"; input: string; progress: ProgressEvent[]; rateLimits: RateLimitSnapshot[] }
  | {
      phase: "report";
      input: string;
      report: InvestigationReport;
      origin: "live" | "cached";
      savedAt: string | null;
    }
  | {
      phase: "error";
      input: string;
      error: ViewError;
      rateLimits: RateLimitSnapshot[];
    };

export function useInvestigation(controller: InvestigationController) {
  const [state, setState] = useState<InvestigationState>({ phase: "idle" });
  const [searching, setSearching] = useState(false);
  const runId = useRef(0);
  const searchInFlight = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const start = useCallback(
    (raw: string) => {
      const input = raw.trim();
      if (!input) return;
      abortRef.current?.abort();
      const abort = new AbortController();
      abortRef.current = abort;
      const id = ++runId.current;
      setState({
        phase: "loading",
        input,
        progress: [],
        rateLimits: controller.rateLimits(),
      });
      void controller
        .investigate(input, {
          signal: abort.signal,
          onProgress: (event) => {
            if (runId.current !== id) return;
            setState((current) =>
              current.phase === "loading"
                ? {
                    ...current,
                    progress: [
                      ...current.progress.filter((item) => item.stage !== event.stage),
                      event,
                    ],
                    rateLimits: controller.rateLimits(),
                  }
                : current,
            );
          },
        })
        .then((report) => {
          if (runId.current !== id) return;
          setState({ phase: "report", input, report, origin: "live", savedAt: null });
        })
        .catch((error: unknown) => {
          if (runId.current !== id) return;
          if (isAbortError(error)) {
            setState({ phase: "idle" });
            return;
          }
          setState({
            phase: "error",
            input,
            error: toViewError(error),
            rateLimits: controller.rateLimits(),
          });
        });
    },
    [controller],
  );

  const cancel = useCallback(() => {
    runId.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    setState({ phase: "idle" });
  }, []);

  const showCached = useCallback((entry: RecentEntry) => {
    runId.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    setState({
      phase: "report",
      input: entry.input,
      report: entry.report,
      origin: "cached",
      savedAt: entry.savedAt,
    });
  }, []);

  const searchText = useCallback(() => {
    if (state.phase !== "report" || searchInFlight.current) return;
    const id = runId.current;
    const abort = new AbortController();
    abortRef.current?.abort();
    abortRef.current = abort;
    searchInFlight.current = true;
    setSearching(true);
    void controller
      .searchText(state.report, { signal: abort.signal })
      .then((report) => {
        if (runId.current !== id) return;
        setState((current) => (current.phase === "report" ? { ...current, report } : current));
      })
      .catch((error: unknown) => {
        if (runId.current !== id || isAbortError(error)) return;
        // The report records search limitations itself; keep the current view.
      })
      .finally(() => {
        searchInFlight.current = false;
        setSearching(false);
      });
  }, [controller, state]);

  const reset = cancel;

  return { state, start, cancel, reset, showCached, searchText, searching };
}
