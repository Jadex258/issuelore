import type {
  InvestigationReport,
  LifecycleState,
  RelatedPullRequest,
  RequestCounts,
  ResourceLink,
  ResourceStatus,
} from "../domain/types";
import { safeExternalUrl } from "./safe-link";

const MAX_RELATED = 30;
const MAX_HISTORY = 50;
const MAX_EVIDENCE = 8;
const MAX_QUOTE = 500;

export function escapeText(text: string): string {
  return (
    text
      // eslint-disable-next-line no-control-regex -- strip control characters from untrusted text
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]+/g, " ")
      .replace(/[\\[\]<>()]/g, (c) => `\\${c}`)
      .replace(/\s+/g, " ")
      .trim()
  );
}

function link(label: string, url: string | null): string {
  const safe = safeExternalUrl(url);
  return safe ? `[${escapeText(label)}](${safe})` : escapeText(label);
}

function quote(text: string): string {
  const bounded = text.length > MAX_QUOTE ? `${text.slice(0, MAX_QUOTE)}…` : text;
  return bounded
    .split(/\r?\n/)
    .map((line) => `> ${escapeText(line)}`)
    .join("\n");
}

function resource(label: string, item: ResourceLink | null, status: ResourceStatus): string[] {
  if (status === "unavailable") {
    const known = item ? ` Known link: ${link(item.path, item.url)}` : "";
    return [`- ${label}: could not be checked (repository metadata unavailable).${known}`];
  }
  if (status === "not_found") {
    return [
      `- ${label}: the repository's community profile did not list this resource. Package-specific instructions may exist elsewhere (for example inside a package directory). This was not a search of the whole default branch.`,
    ];
  }
  if (!item) return [`- ${label}: reported as present but no link was readable.`];
  const lines = [`- ${label}: ${link(item.path, item.url)}`];
  if (item.excerpt) lines.push(`  - Quoted: ${escapeText(item.excerpt.slice(0, 200))}`);
  return lines;
}

function relatedDetailLines(pr: RelatedPullRequest): string[] {
  const lines: string[] = [];
  lines.push(`### #${pr.number} ${escapeText(pr.title)}`, "");
  lines.push(`- Repository: ${link(`${pr.repo.owner}/${pr.repo.repo}`, pr.url)}`);
  lines.push(`- Lifecycle: ${lifecycleLabel(pr.lifecycle)} (${escapeText(pr.lifecycleReason)})`);
  lines.push(`- Relevance: ${pr.relevance} (${escapeText(pr.relevanceReason)})`);
  lines.push(`- Relationship: ${pr.relationship}`);
  lines.push(`- Author: ${pr.author ? escapeText(pr.author) : "unknown"}`);
  if (pr.createdAt) lines.push(`- Created: ${pr.createdAt}`);
  if (pr.mergedAt) lines.push(`- Merged: ${pr.mergedAt}`);
  if (pr.closedAt) lines.push(`- Closed: ${pr.closedAt}`);
  if (pr.files) {
    lines.push(
      `- Files: ${pr.files.total} total (${pr.files.source} source, ${pr.files.docs} documentation, ${pr.files.tests} test, ${pr.files.meta} meta)${pr.filesTruncated ? " - list truncated" : ""}`,
    );
  }
  for (const evidence of pr.evidence.slice(0, MAX_EVIDENCE)) {
    lines.push(`- Evidence (${evidence.tier}): ${escapeText(evidence.claim)}`);
    for (const ref of evidence.refs.slice(0, MAX_EVIDENCE)) {
      lines.push(`  - ${link(ref.quote ?? ref.kind, ref.url)}`);
    }
  }
  lines.push("");
  return lines;
}

function searchUrl(report: InvestigationReport): string {
  const { owner, repo } = report.issue.ref;
  const number = report.issue.ref.number;
  return `https://github.com/${owner}/${repo}/pulls?q=${encodeURIComponent(`is:pr #${number}`)}`;
}

function textSearchSummary(report: InvestigationReport): string {
  const { status, matches } = report.scope.textSearch ?? {
    status: "not_recorded" as const,
    matches: 0,
  };
  switch (status) {
    case "not_recorded":
      return "Text search state was not recorded in this saved report.";
    case "not_requested":
      return "Text search was not run. It is optional: a normal run uses one search request, a cached result uses no request, and retries can use more.";
    case "not_eligible":
      return "Text search was not run because the timeline was not complete or related work was already listed.";
    case "no_hits":
      return "Text search ran and found no additional pull request to list separately.";
    case "matches":
      return `Text search found ${matches} pull request(s) to list separately. They are not linked from the timeline.`;
    case "unavailable":
      return "Text search was unavailable in this run.";
  }
}

const LIFECYCLE_LABELS: Record<LifecycleState, string> = {
  open: "Open",
  draft: "Draft",
  merged: "Merged",
  closed_unmerged: "Closed unmerged",
  unknown: "Unknown",
};

export function lifecycleLabel(state: LifecycleState): string {
  return LIFECYCLE_LABELS[state];
}

function outcomeText(requests: RequestCounts): string {
  const parts: string[] = [];
  if (requests.successful !== null) parts.push(`${requests.successful} successful`);
  if (requests.notModified !== null) parts.push(`${requests.notModified} revalidated`);
  if (requests.failed !== null) parts.push(`${requests.failed} failed`);
  if (parts.length === 0) {
    return "Outcome counts (successful, revalidated, failed) are unavailable for this saved report; they were not recorded.";
  }
  if (parts.length < 3)
    return `Recorded outcomes: ${parts.join(", ")}; the rest were not recorded.`;
  return `Outcomes: ${parts.join(", ")}.`;
}

function provenanceLines(report: InvestigationReport): string[] {
  const requests = report.requests;
  const lines: string[] = [];
  switch (report.dataOrigin) {
    case "cache":
      lines.push(
        "- Data source: cache. No GitHub request was made by the analysis that generated this report, and the data was not re-verified with GitHub.",
      );
      break;
    case "mixed":
      lines.push(
        `- Data source: mixed. ${requests.total} GitHub request attempt(s) were made by the analysis that generated this report and some sections came from its session cache. Not every section was re-checked.`,
      );
      break;
    case "network":
      lines.push(
        `- Data source: GitHub requests in the analysis that generated this report (${requests.total} attempt(s): ${requests.core} core, ${requests.search} search).`,
      );
      break;
    case "unknown":
      lines.push("- Data source: unknown for this report. Treat it as unverified.");
      break;
  }
  lines.push(`- ${outcomeText(requests)}`);
  lines.push(
    requests.lastResponseAt
      ? `- Last GitHub response: ${requests.lastResponseAt}`
      : "- Last GitHub response: unavailable in this report.",
  );
  if (requests.notModified !== null && requests.notModified > 0) {
    lines.push(
      `- ${requests.notModified} response(s) were revalidated with GitHub (304). Their bodies were reused, not fetched again.`,
    );
  }
  lines.push(
    report.status === "partial"
      ? "- The report is partial: some data could not be read."
      : "- The final report status is complete.",
  );
  return lines;
}

export function renderMarkdown(
  report: InvestigationReport,
  context: { savedAt?: string | null } = {},
): string {
  const lines: string[] = [];
  const issue = report.issue;
  lines.push(`# Issue investigation: ${issue.ref.owner}/${issue.ref.repo}#${issue.ref.number}`, "");
  lines.push(`- Issue: ${link(issue.title, issue.htmlUrl)}`);
  lines.push(
    `- State: ${issue.state}${issue.stateReason ? ` (${escapeText(issue.stateReason)})` : ""}`,
  );
  lines.push(`- Repository: ${link(report.repository.fullName, report.repository.htmlUrl)}`);
  lines.push(`- Report generated: ${report.analysisTimestamp}`);
  if (context.savedAt) lines.push(`- Saved report time: ${context.savedAt}`);
  lines.push(`- Status: ${report.status}`);
  lines.push(`- Subject: ${report.subjectKind === "pull_request" ? "pull request" : "issue"}`);
  lines.push(...provenanceLines(report));
  lines.push("");

  if (report.subjectKind === "pull_request") {
    lines.push(
      "> This URL points to a pull request, not an issue. Its issue-style facts are shown. Related-work investigation applies to issues.",
      "",
    );
  }

  const linked = report.relatedPullRequests.filter((pr) => pr.relationship === "linked");
  const textual = report.relatedPullRequests.filter((pr) => pr.relationship === "textual");
  lines.push(`## Related pull requests (${linked.length})`, "");
  if (linked.length === 0) {
    lines.push(
      report.scope.timelineComplete
        ? `No cross-referenced pull request was found in the ${report.scope.timelineEventsRead} timeline events that were read.`
        : `No related pull request is shown, but the timeline was incomplete (${report.scope.timelineEventsRead} events read). This is missing evidence, not proof of absence.`,
      "",
    );
    lines.push(`- ${textSearchSummary(report)}`);
    lines.push(`- ${link("Search pull requests on GitHub", searchUrl(report))}`);
    const resource = report.resources;
    if (resource.contributing) {
      lines.push(`- CONTRIBUTING: ${link(resource.contributing.path, resource.contributing.url)}`);
    } else if (resource.status.contributing === "unavailable") {
      lines.push("- CONTRIBUTING could not be checked: repository metadata was unavailable.");
    } else {
      lines.push(
        "- CONTRIBUTING: the repository's community profile did not list it. Package-specific instructions may exist elsewhere.",
      );
    }
    lines.push("- This does not prove nobody is working on it.", "");
  } else {
    for (const pr of linked.slice(0, MAX_RELATED)) {
      lines.push(...relatedDetailLines(pr));
    }
    if (linked.length > MAX_RELATED) {
      lines.push(
        `_${linked.length - MAX_RELATED} more pull requests omitted from this export._`,
        "",
      );
    }
    lines.push(`> ${report.disclosure.mergedDoesNotMeanFixed}`, "");
  }

  if (textual.length > 0) {
    lines.push(`## Found by text search, not linked (${textual.length})`, "");
    lines.push(
      "These pull requests were found by text search. The timeline did not link them, and their lifecycle was not verified.",
      "",
    );
    for (const pr of textual.slice(0, MAX_RELATED)) {
      lines.push(...relatedDetailLines(pr));
    }
  }

  if (report.partialSignals.length > 0) {
    lines.push("## Possible partial work", "");
    for (const signal of report.partialSignals) {
      lines.push(
        `- ${escapeText(signal.message)} (${signal.pullRequests.map((id) => `#${id.split("#")[1]}`).join(", ")})`,
      );
    }
    lines.push("");
  }

  lines.push(`## History (${report.history.length})`, "");
  if (report.history.length === 0) lines.push("No history entries were extracted.", "");
  for (const entry of report.history.slice(0, MAX_HISTORY)) {
    const when = entry.at.slice(0, 10);
    const actor = entry.actor ? ` by ${escapeText(entry.actor)}` : "";
    const where = entry.url ? ` - ${link("source", entry.url)}` : "";
    lines.push(`- ${when}: ${escapeText(entry.summary)}${actor}${where}`);
    if (entry.quote) lines.push(quote(entry.quote));
  }
  lines.push("");

  lines.push("## Contribution resources", "");
  lines.push(
    ...resource(
      "CONTRIBUTING",
      report.resources.contributing,
      report.resources.status.contributing,
    ),
  );
  lines.push(
    ...resource(
      "Pull request template",
      report.resources.pullRequestTemplate,
      report.resources.status.pullRequestTemplate,
    ),
  );
  for (const command of report.resources.documentedCommands.slice(0, 5)) {
    lines.push(
      `- Command from ${link(command.path, command.url)}: \`${command.excerpt?.replace(/`/g, "'") ?? ""}\``,
    );
  }
  lines.push("");

  lines.push("## Activity", "");
  if (report.activity && report.activity.mergedPullRequestsLast90Days !== null) {
    lines.push(
      `- Merged pull requests since ${report.activity.windowStart}: ${report.activity.mergedPullRequestsLast90Days}${report.activity.incomplete ? " (search reported incomplete results)" : ""}`,
    );
  } else {
    lines.push(
      `- Activity unavailable${report.activity?.unavailableReason ? ` (${escapeText(report.activity.unavailableReason)})` : ""}.`,
    );
  }
  lines.push(
    `- Stars: ${report.repository.stars}; open issues: ${report.repository.openIssues}; archived: ${report.repository.archived}`,
  );
  lines.push("");

  lines.push("## Discovery scope", "");
  lines.push(
    `- Timeline: ${report.scope.timelineEventsRead} events over ${report.scope.timelinePagesRead} pages; truncated: ${report.scope.timelineTruncated}; complete: ${report.scope.timelineComplete}`,
  );
  lines.push(
    `- Pull requests expanded: ${report.scope.enrichedPullRequests} of ${report.scope.enrichmentLimit}`,
  );
  for (const gap of report.scope.unsearchedWork) lines.push(`- Not searched: ${escapeText(gap)}`);
  lines.push("");

  lines.push("## Evidence limitations", "");
  if (report.limitations.length === 0) {
    lines.push("- None observed.", "");
  } else {
    for (const limitation of report.limitations) {
      lines.push(
        `- ${limitation.code}: ${escapeText(limitation.message)} (${escapeText(limitation.scope)})`,
      );
    }
    lines.push("");
  }

  lines.push("## Requests", "");
  lines.push(
    `- ${report.requests.total} network requests: ${report.requests.core} core, ${report.requests.search} search; ${report.requests.retries} retries; ${report.requests.conditional} conditional; ${report.requests.cacheHits} cache hits.`,
  );
  lines.push(
    `- Optional text search: ${report.scope.textSearch?.status ?? "not_recorded"}${(report.scope.textSearch?.matches ?? 0) > 0 ? ` (${report.scope.textSearch?.matches} separate match(es))` : ""}. A normal run uses one search request, a cached result uses no request, and retries can use more. The request counts above are the measured attempts.`,
  );
  if (report.rateLimit.length > 0) {
    for (const snapshot of report.rateLimit) {
      lines.push(
        `- ${snapshot.resource}: ${snapshot.remaining ?? "?"} of ${snapshot.limit ?? "?"} remaining${snapshot.resetAt ? `, resets ${snapshot.resetAt}` : ""}`,
      );
    }
  }
  lines.push("");

  lines.push("## Uncertainty", "");
  lines.push(`- ${report.disclosure.missingDoesNotProveAbsence}`);
  lines.push(`- ${report.disclosure.closedDoesNotProveFix}`);
  lines.push(`- ${report.disclosure.mergedDoesNotMeanFixed}`);
  lines.push(
    "- Relevance and partial-work labels are inferences. A human decides whether an issue is resolved.",
  );
  lines.push("");
  return lines.join("\n");
}
