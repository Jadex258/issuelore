import {
  AbortError,
  addTextSearch,
  BudgetLedger,
  MemoryResponseCache,
  RestGithubClient,
  investigateIssue,
  type InvestigationReport,
  type ProgressEvent,
  type RateLimitSnapshot,
  type Sleep,
} from "@issuelore/engine";

import { createBrowserTransport } from "../adapters/browser-transport";

export type InvestigationRun = {
  signal: AbortSignal;
  onProgress: (event: ProgressEvent) => void;
};

export type SearchRun = { signal: AbortSignal };

export type InvestigationController = {
  investigate(input: string, run: InvestigationRun): Promise<InvestigationReport>;
  searchText(report: InvestigationReport, run: SearchRun): Promise<InvestigationReport>;
  rateLimits(): RateLimitSnapshot[];
};

const sleep: Sleep = (milliseconds, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AbortError());
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, milliseconds);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(new AbortError());
    };
    const cleanup = () => signal?.removeEventListener("abort", onAbort);
    signal?.addEventListener("abort", onAbort, { once: true });
  });

/**
 * Wires the real engine to the browser transport. One ledger and one response
 * cache live for the session so a repeated issue costs zero requests.
 */
export function createBrowserController(): InvestigationController {
  const ledger = new BudgetLedger();
  const cache = new MemoryResponseCache();
  const clock = { now: () => new Date() };
  const client = new RestGithubClient({
    transport: createBrowserTransport(),
    cache,
    ledger,
    clock,
    sleep,
  });
  let counter = 0;

  return {
    investigate(input, { signal, onProgress }) {
      counter++;
      return investigateIssue(input, {
        client,
        ledger,
        clock,
        signal,
        onProgress,
        investigationId: `local-${counter}`,
      });
    },
    rateLimits() {
      return ledger.latestAll();
    },
    searchText(report, { signal }) {
      return addTextSearch(report, { client, ledger, signal });
    },
  };
}
