import { useEffect, useRef } from "react";
import type { RateLimitSnapshot } from "@issuelore/engine";

import type { ViewError } from "../lib/errors";
import { formatDateTime } from "../lib/format";
import type { RecentEntry, RecentProblem } from "../lib/recent-store";

const PROBLEMS: Record<Exclude<RecentProblem, null>, string> = {
  unavailable:
    "Local storage is unavailable. Recent investigations cannot be saved in this browser.",
  corrupted: "Saved investigations were unreadable and were ignored. Clear them below.",
  dropped:
    "Some saved investigations were malformed, obsolete or contained unsafe links, and were dropped.",
  oversized:
    "Saved investigations exceeded the 100 KB limit. The oldest were dropped; nothing truncated is shown as complete.",
};

export type RecentListProps = {
  entries: RecentEntry[];
  problem: RecentProblem;
  notice: string | null;
  onOpen: (entry: RecentEntry) => void;
  onRefresh: (entry: RecentEntry) => void;
  onClear: () => void;
};

export function RecentList({
  entries,
  problem,
  notice,
  onOpen,
  onRefresh,
  onClear,
}: RecentListProps) {
  return (
    <section className="recent" aria-labelledby="recent-title">
      <div className="section-head">
        <h2 id="recent-title">Recent investigations</h2>
        {entries.length > 0 || problem !== null ? (
          <button type="button" className="link-button" onClick={onClear}>
            Clear local data
          </button>
        ) : null}
      </div>
      {problem ? <p className="inline-warning">{PROBLEMS[problem]}</p> : null}
      {notice ? <p className="inline-warning">{notice}</p> : null}
      {entries.length === 0 ? (
        <p className="muted">
          Nothing saved yet. Reports stay in this browser and are never sent to a server.
        </p>
      ) : (
        <ul className="recent-list">
          {entries.map((entry) => (
            <li key={`${entry.input}-${entry.savedAt}`}>
              <button type="button" className="recent-main" onClick={() => onOpen(entry)}>
                <span className="recent-id">
                  {entry.repo}#{entry.number}
                </span>
                <span className="recent-title">{entry.title}</span>
                <span className="recent-time">saved {formatDateTime(entry.savedAt)}</span>
              </button>
              <button type="button" className="quiet-button" onClick={() => onRefresh(entry)}>
                Run again
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export type ErrorViewProps = {
  error: ViewError;
  rateLimits?: RateLimitSnapshot[];
  onRetry: () => void;
  onReset: () => void;
};

export function ErrorView({ error, rateLimits = [], onRetry, onReset }: ErrorViewProps) {
  const heading = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [error.kind]);

  return (
    <section className="state-panel" aria-labelledby="error-title">
      <p className="eyebrow">Investigation stopped</p>
      <h1 id="error-title" className="state-title" tabIndex={-1} ref={heading}>
        {error.title}
      </h1>
      <p>{error.message}</p>
      {error.hint ? <p className="muted">{error.hint}</p> : null}
      {rateLimits.length > 0 ? (
        <ul className="quota-list" aria-label="GitHub quota at the stop">
          {rateLimits.map((snapshot) => (
            <li key={snapshot.resource}>
              <strong>{snapshot.resource}</strong>: {snapshot.remaining ?? "remaining unknown"} of{" "}
              {snapshot.limit ?? "limit unknown"} remaining;{" "}
              {snapshot.resetAt ? `resets ${formatDateTime(snapshot.resetAt)}` : "reset unknown"}.
            </li>
          ))}
        </ul>
      ) : null}
      <div className="state-actions">
        {error.retryable ? (
          <button type="button" className="primary-button" onClick={onRetry}>
            Retry
          </button>
        ) : null}
        <button type="button" className="quiet-button" onClick={onReset}>
          Try another issue
        </button>
      </div>
    </section>
  );
}
