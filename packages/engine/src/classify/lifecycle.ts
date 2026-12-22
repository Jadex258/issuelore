import type { PullRequestPayload, TimelineSourceIssue } from "../github/guards";
import type { LifecycleState } from "../domain/types";

export type LifecycleResult = { state: LifecycleState; reason: string };

function fromState(
  state: string,
  mergedAt: string | null,
  mergedAtKnown: boolean,
  draft: boolean,
): LifecycleResult {
  if (state === "open") {
    if (mergedAt) {
      return { state: "unknown", reason: "Contradictory data: open with a merge timestamp." };
    }
    return draft
      ? { state: "draft", reason: "Open draft pull request." }
      : { state: "open", reason: "Open pull request." };
  }
  if (state === "closed") {
    if (mergedAt) return { state: "merged", reason: `Merged at ${mergedAt}.` };
    if (mergedAtKnown) {
      return { state: "closed_unmerged", reason: "Closed with an explicit null merge field." };
    }
    return {
      state: "unknown",
      reason: "Closed, but the merge field is missing. It is not assumed unmerged.",
    };
  }
  return { state: "unknown", reason: "No usable state was returned." };
}

export function lifecycleFromTimelineSource(source: TimelineSourceIssue): LifecycleResult {
  return fromState(source.state, source.mergedAt, source.mergedAtKnown, source.draft);
}

export function lifecycleFromPullRequest(pr: PullRequestPayload): LifecycleResult {
  return fromState(pr.state, pr.mergedAt, pr.mergedAtKnown, pr.draft);
}
