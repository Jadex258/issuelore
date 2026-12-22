import { detectPartialSignals } from "../classify/partial";
import { lifecycleFromPullRequest, lifecycleFromTimelineSource } from "../classify/lifecycle";
import { classifyRelevance, summarizeFiles } from "../classify/relevance";
import { lifecyclePriority, relatedIdentity } from "../classify/relationship";
import type {
  ActivitySummary,
  ContributionResources,
  Evidence,
  InvestigationReport,
  InvestigationScope,
  IssueSummary,
  Limitation,
  LimitationCode,
  PartialSignalView,
  ProgressEvent,
  RelatedPullRequest,
  RepoRef,
  RepositorySummary,
  ResourceLink,
  SubjectKind,
  TextSearchStatus,
} from "../domain/types";
import { AbortError, GithubError, isAbortError } from "../errors";
import type { GithubClient } from "../github/client";
import { endpoints } from "../github/endpoints";
import { readPages } from "../github/pagination";
import type { BudgetLedger } from "../github/rate-limit";
import type { Clock } from "../github/rest-client";
import type {
  IssuePayload,
  RepositoryPayload,
  TimelineEvent,
  TimelineSourceIssue,
} from "../github/guards";
import { parseIssueInput } from "../url/parse-issue-input";
import { buildReport } from "../report/build";
import { deriveDataOrigin } from "../report/provenance";
import { buildHistory } from "./history";
import { extractSameRepoMentions } from "./mentions";
import { textualRelated } from "./text-search";

export const ENGINE_VERSION = "0.1.0";
export const DEFAULT_MAX_TIMELINE_PAGES = 3;
export const DEFAULT_MAX_ENRICHED_PULL_REQUESTS = 8;
export const HISTORY_LIMIT = 100;

export type InvestigationDeps = {
  client: GithubClient;
  clock: Clock;
  ledger: BudgetLedger;
  investigationId: string;
  signal?: AbortSignal;
  onProgress?: (event: ProgressEvent) => void;
  maxTimelinePages?: number;
  maxEnrichedPullRequests?: number;
  includeTextSearch?: boolean;
  engineVersion?: string;
};

type LimitationSink = {
  add: (code: LimitationCode, message: string, scope: string) => void;
  all: () => Limitation[];
};

function createLimitationSink(): LimitationSink {
  const seen = new Set<string>();
  const items: Limitation[] = [];
  return {
    add(code, message, scope) {
      const key = `${code}|${scope}`;
      if (seen.has(key)) return;
      seen.add(key);
      items.push({ code, message, scope });
    },
    all() {
      return items;
    },
  };
}

function limitationCodeFor(error: GithubError): LimitationCode {
  switch (error.code) {
    case "rate_limited":
      return "rate_limited";
    case "malformed_response":
      return "malformed_response";
    case "redirect_rejected":
      return "redirect_rejected";
    case "aborted":
      return "timeline_incomplete";
    default:
      return "resource_unavailable";
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new AbortError();
}

function issueSummary(
  payload: IssuePayload,
  ref: IssueRefLike,
  mentionedIssues: number[] = [],
): IssueSummary {
  return {
    ref,
    title: payload.title,
    state: payload.state,
    stateReason: payload.stateReason,
    labels: payload.labels,
    author: payload.author,
    authorAssociation: payload.authorAssociation,
    createdAt: payload.createdAt,
    updatedAt: payload.updatedAt,
    closedAt: payload.closedAt,
    comments: payload.comments,
    htmlUrl: payload.htmlUrl,
    locked: payload.locked,
    isPullRequest: payload.isPullRequest,
    mentionedIssues,
  };
}

type IssueRefLike = { owner: string; repo: string; number: number };

function repositorySummary(payload: RepositoryPayload, ref: RepoRef): RepositorySummary {
  return {
    ref,
    fullName: payload.fullName,
    htmlUrl: payload.htmlUrl,
    description: payload.description,
    stars: payload.stars,
    forks: payload.forks,
    openIssues: payload.openIssues,
    defaultBranch: payload.defaultBranch,
    archived: payload.archived,
    hasIssues: payload.hasIssues,
    pushedAt: payload.pushedAt,
    license: payload.license,
    ownerType: payload.ownerType,
  };
}

function pathFromBlobUrl(htmlUrl: string, ref: RepoRef): string | null {
  let url: URL;
  try {
    url = new URL(htmlUrl);
  } catch {
    return null;
  }
  if (url.origin !== "https://github.com") return null;
  let parts: string[];
  try {
    parts = url.pathname
      .split("/")
      .filter(Boolean)
      .map((part) => decodeURIComponent(part));
  } catch {
    return null;
  }
  const [owner, repo, marker, , ...rest] = parts;
  if (!owner || !repo || marker !== "blob") return null;
  if (
    owner.toLowerCase() !== ref.owner.toLowerCase() ||
    repo.toLowerCase() !== ref.repo.toLowerCase()
  ) {
    return null;
  }
  if (rest.length === 0 || rest.some((part) => part === "." || part === "..")) return null;
  return rest.join("/");
}

function firstMeaningfulLine(text: string): string | undefined {
  const line = text
    .split(/\r?\n/)
    .map((entry) => entry.replace(/^#+\s*/, "").trim())
    .find((entry) => entry.length > 0);
  if (!line) return undefined;
  return line.length > 160 ? `${line.slice(0, 160)}…` : line;
}

const COMMAND =
  /^\s*(?:[-*]\s*)?(?:`)?((?:npm|pnpm|yarn|npx|dart|flutter|go|cargo|pytest|python|make|mvn|gradle|bundle|composer|dotnet|deno|bun)\b[^\n`]*)/;

function extractDocumentedCommands(text: string, url: string, path: string): ResourceLink[] {
  const seen = new Set<string>();
  const commands: ResourceLink[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = COMMAND.exec(line);
    if (!match?.[1]) continue;
    const command = match[1].trim();
    if (!/(test|format|lint|analy[sz]e|check)/i.test(command)) continue;
    if (seen.has(command)) continue;
    seen.add(command);
    commands.push({
      label: "Documented command",
      path,
      url,
      excerpt: command.length > 160 ? `${command.slice(0, 160)}…` : command,
    });
    if (commands.length >= 5) break;
  }
  return commands;
}

function evidence(claim: string, url: string, tier: Evidence["tier"] = "E1"): Evidence {
  return { claim, tier, refs: [{ kind: "html", url }] };
}

function fromTimelineSource(source: TimelineSourceIssue): RelatedPullRequest {
  const lifecycle = lifecycleFromTimelineSource(source);
  return {
    identity: relatedIdentity(source.repo, source.number),
    repo: source.repo,
    number: source.number,
    title: source.title,
    author: source.author,
    url: source.htmlUrl,
    lifecycle: lifecycle.state,
    lifecycleReason: lifecycle.reason,
    relationship: "linked",
    relevance: "uncertain",
    relevanceReason: "Not expanded yet.",
    createdAt: source.createdAt,
    mergedAt: source.mergedAt,
    closedAt: source.closedAt,
    draft: source.draft,
    files: null,
    filesTruncated: false,
    evidence: [evidence("Cross-referenced in the issue timeline.", source.htmlUrl)],
    confidence: "confirmed",
  };
}

export async function investigateIssue(
  rawInput: string,
  deps: InvestigationDeps,
): Promise<InvestigationReport> {
  const parsed = parseIssueInput(rawInput);
  const { client, clock, ledger, signal } = deps;
  const progress = deps.onProgress ?? (() => {});
  const limitations = createLimitationSink();
  const budgetMark = ledger.mark();
  const analysisTimestamp = clock.now().toISOString();
  const maxTimelinePages = deps.maxTimelinePages ?? DEFAULT_MAX_TIMELINE_PAGES;
  const enrichmentLimit = deps.maxEnrichedPullRequests ?? DEFAULT_MAX_ENRICHED_PULL_REQUESTS;

  progress({ stage: "resolve", status: "started" });
  const repoResult = await client.getRepository(parsed.ref, signal);
  if (!repoResult.ok) {
    progress({ stage: "resolve", status: "failed", detail: repoResult.error.code });
    throw repoResult.error;
  }
  const issueResult = await client.getIssue(parsed.ref, signal);
  if (!issueResult.ok) {
    progress({ stage: "resolve", status: "failed", detail: issueResult.error.code });
    throw issueResult.error;
  }
  const repository = repositorySummary(repoResult.value, parsed.ref);
  const mentionedIssues = issueResult.value.isPullRequest
    ? extractSameRepoMentions(issueResult.value.body, parsed.ref, issueResult.value.number)
    : [];
  const issue = issueSummary(issueResult.value, parsed.ref, mentionedIssues);
  progress({ stage: "resolve", status: "completed" });

  const emptyResources: ContributionResources = {
    contributing: null,
    pullRequestTemplate: null,
    documentedCommands: [],
    status: {
      communityProfile: "unavailable",
      contributing: "unavailable",
      pullRequestTemplate: "unavailable",
    },
  };

  if (issue.isPullRequest) {
    limitations.add(
      "input_is_pull_request",
      "The URL points to a pull request. Related-work investigation applies to issues.",
      "input",
    );
    const subjectKind: SubjectKind = "pull_request";
    const requests = ledger.summarySince(budgetMark);
    return buildReport({
      engineVersion: deps.engineVersion ?? ENGINE_VERSION,
      investigationId: deps.investigationId,
      analysisTimestamp,
      subjectKind,
      input: { original: parsed.original, canonical: parsed.canonical, ref: parsed.ref },
      status: "complete",
      dataOrigin: deriveDataOrigin(requests),
      issue,
      repository,
      relatedPullRequests: [],
      partialSignals: [],
      history: [],
      resources: emptyResources,
      activity: null,
      scope: {
        timelineEventsRead: 0,
        timelinePagesRead: 0,
        timelineTruncated: false,
        timelineComplete: false,
        enrichedPullRequests: 0,
        enrichmentLimit,
        unsearchedWork: ["Related-work investigation is not performed for pull requests."],
        textSearch: { status: "not_eligible", matches: 0 },
      },
      limitations: limitations.all(),
      rateLimit: ledger.latestAll(),
      requests,
    });
  }

  // Timeline. Page failures keep earlier pages.
  progress({ stage: "timeline", status: "started" });
  const timeline: TimelineEvent[] = [];
  let timelinePages = 0;
  let timelineComplete = false;
  let timelineTruncated = false;
  for (;;) {
    throwIfAborted(signal);
    if (timelinePages >= maxTimelinePages) {
      timelineTruncated = true;
      break;
    }
    const page = timelinePages + 1;
    const pageResult = await client.listTimeline(parsed.ref, page, signal);
    if (!pageResult.ok) {
      limitations.add(
        limitationCodeFor(pageResult.error),
        `Timeline page ${page} could not be read: ${pageResult.error.message}`,
        "timeline",
      );
      break;
    }
    timelinePages++;
    timeline.push(...pageResult.value.items);
    if (pageResult.value.dropped > 0) {
      limitations.add(
        "malformed_response",
        `${pageResult.value.dropped} timeline events could not be read and were skipped.`,
        `timeline page ${page}`,
      );
    }
    if (pageResult.value.rawCount < pageResult.value.perPage) {
      timelineComplete = true;
      break;
    }
    if (timelinePages >= maxTimelinePages) {
      timelineTruncated = true;
      break;
    }
  }
  if (timelineTruncated) {
    limitations.add(
      "timeline_truncated",
      `Timeline was capped after ${timeline.length} events. Later history was not examined.`,
      "timeline",
    );
  }
  progress({
    stage: "timeline",
    status: timelineComplete || timelineTruncated ? "completed" : "failed",
  });

  // Related pull requests.
  progress({ stage: "pull_requests", status: "started" });
  const candidates: RelatedPullRequest[] = [];
  const byIdentity = new Map<string, RelatedPullRequest>();
  for (const event of timeline) {
    if (event.event !== "cross-referenced" || !event.source.isPullRequest) continue;
    const identity = relatedIdentity(event.source.repo, event.source.number);
    const existing = byIdentity.get(identity);
    if (existing) {
      existing.evidence.push(
        evidence("Also cross-referenced in the issue timeline.", event.source.htmlUrl),
      );
      continue;
    }
    const candidate = fromTimelineSource(event.source);
    byIdentity.set(identity, candidate);
    candidates.push(candidate);
  }
  candidates.sort(
    (a, b) =>
      lifecyclePriority(a.lifecycle) - lifecyclePriority(b.lifecycle) ||
      a.repo.owner.localeCompare(b.repo.owner) ||
      a.repo.repo.localeCompare(b.repo.repo) ||
      a.number - b.number,
  );

  const related: RelatedPullRequest[] = [];
  let enrichedCount = 0;
  let rateLimitedDuringEnrichment = false;

  for (const [index, candidate] of candidates.entries()) {
    throwIfAborted(signal);
    if (index >= enrichmentLimit) {
      related.push({
        ...candidate,
        relevanceReason: "Not expanded: beyond the enrichment limit.",
        confidence: "uncertain",
      });
      continue;
    }
    if (rateLimitedDuringEnrichment) {
      related.push({
        ...candidate,
        relevanceReason: "Not expanded: API rate limit.",
        confidence: "uncertain",
      });
      continue;
    }

    const prResult = await client.getPullRequest(candidate.repo, candidate.number, signal);
    if (!prResult.ok) {
      if (prResult.error.code === "rate_limited") {
        rateLimitedDuringEnrichment = true;
        limitations.add(
          "rate_limited",
          "Pull request details stopped at the API rate limit.",
          candidate.identity,
        );
      } else {
        limitations.add(
          limitationCodeFor(prResult.error),
          `Pull request ${candidate.identity} could not be read: ${prResult.error.message}`,
          candidate.identity,
        );
      }
      related.push({
        ...candidate,
        relevanceReason: "Pull request details were unavailable.",
        confidence: "uncertain",
      });
      continue;
    }
    enrichedCount++;

    let files: { filename: string }[] | null = null;
    let filesTruncated = false;
    let filesUnavailable = false;
    try {
      const read = await readPages(
        async (page) => {
          const result = await client.listPullRequestFiles(
            candidate.repo,
            candidate.number,
            page,
            signal,
          );
          if (!result.ok) throw result.error;
          return { items: result.value.items, page, perPage: result.value.perPage };
        },
        { maxPages: 1 },
      );
      files = read.items;
      filesTruncated = read.truncated;
      if (filesTruncated) {
        limitations.add(
          "files_truncated",
          "The changed-file list was capped at one page.",
          candidate.identity,
        );
      }
    } catch (error) {
      if (isAbortError(error)) throw new AbortError();
      filesUnavailable = true;
      limitations.add(
        "files_unavailable",
        `Changed files for ${candidate.identity} could not be read.`,
        candidate.identity,
      );
    }

    const pr = prResult.value;
    const lifecycle = lifecycleFromPullRequest(pr);
    const relevance = filesUnavailable
      ? { relevance: "uncertain" as const, reason: "Files unavailable. Relevance is not guessed." }
      : classifyRelevance(files, pr.title);
    const fileSummary = files ? summarizeFiles(files) : null;
    related.push({
      ...candidate,
      title: pr.title,
      author: pr.author,
      url: pr.htmlUrl,
      lifecycle: lifecycle.state,
      lifecycleReason: lifecycle.reason,
      relevance: relevance.relevance,
      relevanceReason: relevance.reason,
      createdAt: pr.createdAt,
      mergedAt: pr.mergedAt,
      closedAt: pr.closedAt,
      draft: pr.draft,
      files: fileSummary,
      filesTruncated,
      confidence: files ? "likely" : "uncertain",
      evidence: [
        ...candidate.evidence,
        evidence(
          "Pull request lifecycle read from the API.",
          endpoints.pullRequest(candidate.repo, candidate.number),
        ),
        ...(files
          ? [
              evidence(
                "Changed files read from the API.",
                endpoints.pullRequestFiles(candidate.repo, candidate.number, 1),
              ),
            ]
          : []),
      ],
    });
  }
  progress({ stage: "pull_requests", status: "completed" });

  // Optional textual search. Off by default. Only when the timeline found nothing.
  const linkedCount = related.length;
  let textSearch: { status: TextSearchStatus; matches: number } = {
    status: timelineComplete ? "not_requested" : "not_eligible",
    matches: 0,
  };
  if (deps.includeTextSearch && timelineComplete && linkedCount === 0) {
    throwIfAborted(signal);
    const query = `repo:${parsed.ref.owner}/${parsed.ref.repo} type:pr "#${parsed.ref.number}"`;
    const searchResult = await client.searchIssues(query, 30, 1, signal);
    if (searchResult.ok) {
      let added = 0;
      for (const item of searchResult.value.items) {
        if (!item.isPullRequest) continue;
        const relatedItem = textualRelated(item, parsed.ref);
        if (related.some((pr) => pr.identity === relatedItem.identity)) continue;
        related.push(relatedItem);
        added++;
      }
      if (searchResult.value.incomplete) {
        limitations.add(
          "search_incomplete",
          "GitHub reported incomplete text-search results.",
          "text_search",
        );
      }
      textSearch = { status: added > 0 ? "matches" : "no_hits", matches: added };
    } else {
      textSearch = { status: "unavailable", matches: 0 };
      if (searchResult.error.code !== "rate_limited") {
        limitations.add("search_unavailable", "The optional text search failed.", "text_search");
      }
    }
  } else if (deps.includeTextSearch && linkedCount > 0) {
    textSearch = { status: "not_eligible", matches: 0 };
  }

  // Contribution resources.
  progress({ stage: "resources", status: "started" });
  const resources: ContributionResources = { ...emptyResources, documentedCommands: [] };
  const communityResult = await client.getCommunityProfile(parsed.ref, signal);
  if (!communityResult.ok) {
    limitations.add(
      limitationCodeFor(communityResult.error),
      `The community profile could not be read: ${communityResult.error.message}`,
      "community_profile",
    );
  } else {
    const wanted: {
      key: "contributing" | "pullRequestTemplate";
      label: string;
      url: string | null;
    }[] = [
      { key: "contributing", label: "CONTRIBUTING", url: communityResult.value.contributing },
      {
        key: "pullRequestTemplate",
        label: "Pull request template",
        url: communityResult.value.pullRequestTemplate,
      },
    ];
    resources.status.communityProfile = "found";
    resources.status.contributing = communityResult.value.contributing ? "found" : "not_found";
    resources.status.pullRequestTemplate = communityResult.value.pullRequestTemplate
      ? "found"
      : "not_found";
    for (const item of wanted) {
      if (!item.url) continue;
      const path = pathFromBlobUrl(item.url, parsed.ref);
      if (!path) {
        limitations.add(
          "resource_unavailable",
          `Could not derive a safe path for ${item.label}.`,
          item.label,
        );
        continue;
      }
      const link: ResourceLink = { label: item.label, path, url: item.url };
      const contentResult = await client.getContent(
        parsed.ref,
        path,
        repository.defaultBranch,
        signal,
      );
      if (!contentResult.ok) {
        limitations.add(
          limitationCodeFor(contentResult.error),
          `${item.label} content could not be read. The link is still shown.`,
          item.label,
        );
        resources[item.key] = link;
        continue;
      }
      const excerpt = firstMeaningfulLine(contentResult.value.text);
      resources[item.key] = excerpt ? { ...link, excerpt } : link;
      if (item.key === "contributing") {
        resources.documentedCommands = extractDocumentedCommands(
          contentResult.value.text,
          item.url,
          path,
        );
      }
    }
  }
  progress({ stage: "resources", status: "completed" });

  // Activity. One optional search on the default path.
  progress({ stage: "activity", status: "started" });
  const windowStart = new Date(clock.now().getTime() - 90 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const activityQuery = `repo:${parsed.ref.owner}/${parsed.ref.repo} type:pr is:merged merged:>=${windowStart}`;
  const activityResult = await client.searchIssues(activityQuery, 1, 1, signal);
  let activity: ActivitySummary;
  if (activityResult.ok) {
    activity = {
      mergedPullRequestsLast90Days: activityResult.value.totalCount,
      windowStart,
      incomplete: activityResult.value.incomplete,
      unavailableReason: null,
    };
    if (activityResult.value.incomplete) {
      limitations.add(
        "search_incomplete",
        "GitHub reported incomplete search results.",
        "activity",
      );
    }
  } else {
    activity = {
      mergedPullRequestsLast90Days: null,
      windowStart,
      incomplete: false,
      unavailableReason: activityResult.error.code,
    };
    limitations.add(
      limitationCodeFor(activityResult.error),
      `Merged pull request activity was unavailable: ${activityResult.error.message}`,
      "activity",
    );
  }
  progress({
    stage: "activity",
    status: activity?.mergedPullRequestsLast90Days === null ? "failed" : "completed",
  });

  const historyResult = buildHistory(timeline, HISTORY_LIMIT);
  if (historyResult.omitted > 0) {
    limitations.add(
      "history_truncated",
      `${historyResult.omitted} history entries were omitted from the condensed view.`,
      "history",
    );
  }

  const partialSignals: PartialSignalView[] = detectPartialSignals(issue, related);
  const scope: InvestigationScope = {
    timelineEventsRead: timeline.length,
    timelinePagesRead: timelinePages,
    timelineTruncated,
    timelineComplete,
    enrichedPullRequests: enrichedCount,
    enrichmentLimit,
    unsearchedWork: [
      "Pull requests that never reference this issue in text or timeline",
      "Work in forks that was never proposed upstream",
      "Related work in other repositories that was not linked",
      ...(timelineTruncated ? ["Timeline events after the page cap"] : []),
      ...(textSearch.status === "not_requested"
        ? ["Textual pull request matches (optional search is off)"]
        : []),
    ],
    textSearch,
  };

  const requests = ledger.summarySince(budgetMark);
  return buildReport({
    engineVersion: deps.engineVersion ?? ENGINE_VERSION,
    investigationId: deps.investigationId,
    analysisTimestamp,
    subjectKind: "issue",
    input: { original: parsed.original, canonical: parsed.canonical, ref: parsed.ref },
    status: limitations.all().length > 0 ? "partial" : "complete",
    dataOrigin: deriveDataOrigin(requests),
    issue,
    repository,
    relatedPullRequests: related,
    partialSignals,
    history: historyResult.entries,
    resources,
    activity,
    scope,
    limitations: limitations.all(),
    rateLimit: ledger.latestAll(),
    requests,
  });
}
