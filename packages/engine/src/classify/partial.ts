import type { RelatedPullRequest } from "../domain/types";

export type PartialSignal = {
  kind: "merged_implementation_on_open_issue";
  message: string;
  pullRequests: string[];
  needsHumanReview: true;
};

/**
 * Returns interpretation candidates only. It never asserts that an issue is
 * resolved or that a PR fully addresses it.
 */
export function detectPartialSignals(
  issue: { state: "open" | "closed"; isPullRequest: boolean },
  related: readonly RelatedPullRequest[],
): PartialSignal[] {
  if (issue.isPullRequest || issue.state !== "open") return [];
  const merged = related.filter(
    (pr) =>
      pr.lifecycle === "merged" && (pr.relevance === "implementation" || pr.relevance === "mixed"),
  );
  if (merged.length === 0) return [];
  return [
    {
      kind: "merged_implementation_on_open_issue",
      message:
        "A merged implementation pull request exists while this issue is open. It may address part of the work. Maintainers decide whether the issue is resolved.",
      pullRequests: merged.map((pr) => pr.identity),
      needsHumanReview: true,
    },
  ];
}
