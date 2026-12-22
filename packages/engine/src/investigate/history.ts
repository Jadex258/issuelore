import type { HistoryEntry } from "../domain/types";
import type { TimelineEvent } from "../github/guards";

const MAINTAINER_ASSOCIATIONS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const QUOTE_LIMIT = 280;

const FRIENDLY_OTHER: Record<string, string> = {
  connected: "Issue connected to another issue",
  disconnected: "Issue disconnected",
  locked: "Conversation locked",
  unlocked: "Conversation unlocked",
  renamed: "Issue renamed",
  marked_as_duplicate: "Marked as duplicate",
  unmarked_as_duplicate: "Duplicate mark removed",
  reviewed: "Review submitted",
  review_requested: "Review requested",
  review_request_removed: "Review request removed",
};

function short(text: string, limit = QUOTE_LIMIT): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  return collapsed.length > limit ? `${collapsed.slice(0, limit)}…` : collapsed;
}

export type HistoryResult = {
  entries: HistoryEntry[];
  omitted: number;
  maintainerComments: number;
};

export function buildHistory(events: readonly TimelineEvent[], maxEntries: number): HistoryResult {
  const entries: HistoryEntry[] = [];
  let maintainerComments = 0;

  for (const event of events) {
    switch (event.event) {
      case "cross-referenced":
        entries.push({
          at: event.at,
          kind: "cross_reference",
          summary: `${event.source.isPullRequest ? "Pull request" : "Issue"} ${event.source.repo.owner}/${event.source.repo.repo}#${event.source.number} cross-referenced${event.source.isPullRequest ? ` (state: ${event.source.state})` : ""}`,
          actor: event.actor,
          url: event.source.htmlUrl,
        });
        break;
      case "commented":
        if (event.authorAssociation && MAINTAINER_ASSOCIATIONS.has(event.authorAssociation)) {
          maintainerComments++;
          entries.push({
            at: event.at,
            kind: "comment",
            summary: "Maintainer comment",
            actor: event.actor,
            url: event.url,
            quote: short(event.body),
          });
        }
        break;
      case "closed":
        entries.push({
          at: event.at,
          kind: "closed",
          summary: event.stateReason ? `Closed (${event.stateReason})` : "Closed",
          actor: event.actor,
          url: null,
        });
        break;
      case "reopened":
        entries.push({
          at: event.at,
          kind: "reopened",
          summary: "Reopened",
          actor: event.actor,
          url: null,
        });
        break;
      case "assigned":
        entries.push({
          at: event.at,
          kind: "assigned",
          summary: `Assigned to ${event.assignee ?? "someone"}`,
          actor: event.actor,
          url: null,
        });
        break;
      case "unassigned":
        entries.push({
          at: event.at,
          kind: "unassigned",
          summary: `Unassigned from ${event.assignee ?? "someone"}`,
          actor: event.actor,
          url: null,
        });
        break;
      case "labeled":
        entries.push({
          at: event.at,
          kind: "labeled",
          summary: `Label added: ${event.label ?? "unknown"}`,
          actor: event.actor,
          url: null,
        });
        break;
      case "milestoned":
        entries.push({
          at: event.at,
          kind: "milestoned",
          summary: `Milestone: ${event.milestone ?? "unknown"}`,
          actor: event.actor,
          url: null,
        });
        break;
      case "referenced":
      case "committed":
        entries.push({
          at: event.at,
          kind: "commit_reference",
          summary: event.sha ? `Commit ${event.sha.slice(0, 7)} referenced` : "Commit referenced",
          actor: event.actor,
          url: null,
        });
        break;
      case "other": {
        const friendly = FRIENDLY_OTHER[event.name];
        if (friendly) {
          entries.push({
            at: event.at,
            kind: "other",
            summary: friendly,
            actor: event.actor,
            url: null,
          });
        }
        break;
      }
    }
  }

  entries.sort((a, b) =>
    a.at === b.at ? a.summary.localeCompare(b.summary) : a.at.localeCompare(b.at),
  );
  const omitted = Math.max(0, entries.length - maxEntries);
  return { entries: entries.slice(0, maxEntries), omitted, maintainerComments };
}
