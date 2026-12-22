import type { ProgressEvent, ProgressStage, RateLimitSnapshot } from "@issuelore/engine";

import { formatDateTime } from "../lib/format";

const STAGES: { key: ProgressStage; label: string }[] = [
  { key: "resolve", label: "Resolve the issue" },
  { key: "timeline", label: "Read the timeline" },
  { key: "pull_requests", label: "Check related pull requests" },
  { key: "resources", label: "Read contribution resources" },
  { key: "activity", label: "Check repository activity" },
];

const STATUS_WORD: Record<ProgressEvent["status"], string> = {
  started: "running",
  completed: "done",
  failed: "failed",
  skipped: "skipped",
};

export type StagesProps = {
  input: string;
  progress: ProgressEvent[];
  rateLimits: RateLimitSnapshot[];
  onCancel: () => void;
};

export function Stages({ input, progress, rateLimits, onCancel }: StagesProps) {
  const byStage = new Map(progress.map((event) => [event.stage, event]));
  const core = rateLimits.find((snapshot) => snapshot.resource === "core");
  const search = rateLimits.find((snapshot) => snapshot.resource === "search");
  const announcement = STAGES.map((stage) => {
    const event = byStage.get(stage.key);
    return `${stage.label}: ${event ? STATUS_WORD[event.status] : "pending"}`;
  }).join(". ");

  return (
    <section className="stage-panel" aria-labelledby="stage-title">
      <div className="stage-head">
        <div>
          <p className="eyebrow">Investigating</p>
          <h1 id="stage-title" className="stage-title">
            {input}
          </h1>
        </div>
        <button type="button" className="quiet-button" onClick={onCancel}>
          Cancel
        </button>
      </div>
      <ol className="stage-list">
        {STAGES.map((stage) => {
          const event = byStage.get(stage.key);
          const status = event?.status ?? "pending";
          return (
            <li key={stage.key} className={`stage stage-${status}`}>
              <span className="stage-indicator" aria-hidden="true" />
              <span className="stage-label">{stage.label}</span>
              <span className="stage-status">{event ? STATUS_WORD[event.status] : "pending"}</span>
              {event?.detail ? <span className="stage-detail">{event.detail}</span> : null}
            </li>
          );
        })}
      </ol>
      <p className="quota-line">
        {core
          ? `Core API: ${core.remaining ?? "?"} of ${core.limit ?? "?"} requests left${core.resetAt ? ` · resets ${formatDateTime(core.resetAt)}` : ""}.`
          : "The request budget appears after GitHub answers the first request."}
        {search ? ` Search: ${search.remaining ?? "?"} of ${search.limit ?? "?"} left.` : ""}
      </p>
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
}
