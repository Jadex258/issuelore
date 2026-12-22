import { relatedIdentity } from "../classify/relationship";
import { parseRepositoryApiUrl } from "../domain/identity";
import type {
  IssueRef,
  InvestigationReport,
  Limitation,
  RelatedPullRequest,
  RequestCounts,
  TextSearchStatus,
} from "../domain/types";
import { AbortError } from "../errors";
import type { GithubClient } from "../github/client";
import type { SearchItemPayload } from "../github/guards";
import type { BudgetLedger } from "../github/rate-limit";
import { deriveDataOrigin } from "../report/provenance";

export type TextSearchDeps = {
  client: GithubClient;
  ledger: BudgetLedger;
  signal?: AbortSignal;
};

export function textSearchQuery(ref: IssueRef): string {
  return `repo:${ref.owner}/${ref.repo} type:pr "#${ref.number}"`;
}

/**
 * Returns a bounded slice of the real source text around the first clear
 * mention. A mention must not be part of a longer number.
 */
export function mentionExcerpt(text: string | null, number: number): string | null {
  if (!text) return null;
  const pattern = new RegExp(`#${number}(?!\\d)`, "g");
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > 0 && /[\w#]/.test(text[index - 1]!)) continue;
    const start = Math.max(0, index - 80);
    const end = Math.min(text.length, index + 160);
    const excerpt = text.slice(start, end).replace(/\s+/g, " ").trim();
    return `${start > 0 ? "…" : ""}${excerpt}${end < text.length ? "…" : ""}`;
  }
  return null;
}

/** Builds an unlinked textual hit. It is never an implementation or a lifecycle fact. */
export function textualRelated(item: SearchItemPayload, ref: IssueRef): RelatedPullRequest {
  const repo = parseRepositoryApiUrl(item.repositoryUrl) ?? {
    owner: ref.owner,
    repo: ref.repo,
  };
  const excerpt = mentionExcerpt(item.body, ref.number) ?? mentionExcerpt(item.title, ref.number);
  return {
    identity: relatedIdentity(repo, item.number),
    repo,
    number: item.number,
    title: item.title,
    author: null,
    url: item.htmlUrl,
    lifecycle: "unknown",
    lifecycleReason: "Search results do not carry a reliable lifecycle.",
    relationship: "textual",
    relevance: "uncertain",
    relevanceReason: "Found by text search only; files were not read.",
    createdAt: null,
    mergedAt: null,
    closedAt: null,
    draft: false,
    files: null,
    filesTruncated: false,
    evidence: [
      {
        claim: excerpt
          ? "Found by text search; not linked from the timeline. The matching source text is quoted."
          : "Found by text search; not linked from the timeline. No matching excerpt was available.",
        tier: "E3",
        refs: [
          {
            kind: "quote",
            url: item.htmlUrl,
            ...(excerpt ? { quote: excerpt } : {}),
          },
        ],
      },
    ],
    confidence: "uncertain",
  };
}

/** True when an optional text search can add honest new evidence to this report. */
export function canSearchText(report: InvestigationReport): boolean {
  if (report.subjectKind !== "issue") return false;
  if (!report.scope.timelineComplete) return false;
  if (report.relatedPullRequests.some((pr) => pr.relationship === "linked")) return false;
  return (report.scope.textSearch?.status ?? "not_recorded") !== "matches";
}

function mergeNullable(old: number | null, added: number): number | null {
  return old === null ? added : old + added;
}

function mergeRequests(old: RequestCounts, added: RequestCounts): RequestCounts {
  const byPurpose = { ...old.byPurpose };
  for (const [key, value] of Object.entries(added.byPurpose)) {
    byPurpose[key] = (byPurpose[key] ?? 0) + value;
  }
  const withOutcomes =
    added.total === 0
      ? {
          successful: old.successful,
          notModified: old.notModified,
          failed: old.failed,
        }
      : {
          successful: mergeNullable(old.successful, added.successful ?? 0),
          notModified: mergeNullable(old.notModified, added.notModified ?? 0),
          failed: mergeNullable(old.failed, added.failed ?? 0),
        };
  return {
    total: old.total + added.total,
    core: old.core + added.core,
    search: old.search + added.search,
    byPurpose,
    retries: old.retries + added.retries,
    redirects: old.redirects + added.redirects,
    conditional: old.conditional + added.conditional,
    cacheHits: old.cacheHits + added.cacheHits,
    ...withOutcomes,
    lastResponseAt: added.lastResponseAt ?? old.lastResponseAt,
  };
}

function addLimitations(report: InvestigationReport, added: Limitation[]): Limitation[] {
  const merged = [...report.limitations];
  for (const limitation of added) {
    if (merged.some((item) => item.code === limitation.code && item.scope === limitation.scope)) {
      continue;
    }
    merged.push(limitation);
  }
  return merged.sort((a, b) => a.code.localeCompare(b.code) || a.scope.localeCompare(b.scope));
}

function applySearch(
  report: InvestigationReport,
  deps: TextSearchDeps,
  textSearch: { status: TextSearchStatus; matches: number },
  newLimitations: Limitation[],
  added: RequestCounts,
  newItems: RelatedPullRequest[] = [],
): InvestigationReport {
  const requests = mergeRequests(report.requests, added);
  const limitations = addLimitations(report, newLimitations);
  return {
    ...report,
    relatedPullRequests: [...report.relatedPullRequests, ...newItems],
    scope: {
      ...report.scope,
      textSearch,
      unsearchedWork: report.scope.unsearchedWork.filter(
        (item) => !item.startsWith("Textual pull request matches"),
      ),
    },
    requests,
    dataOrigin: deriveDataOrigin(requests),
    rateLimit: deps.ledger.latestAll(),
    limitations,
    status: report.status === "partial" || newLimitations.length > 0 ? "partial" : "complete",
  };
}

/**
 * Runs exactly the optional text search for an existing report and merges its
 * evidence. It never re-runs the issue, timeline or enrichment requests. A warm
 * cache makes it a zero-request update; an expired cache costs one search.
 */
export async function addTextSearch(
  report: InvestigationReport,
  deps: TextSearchDeps,
): Promise<InvestigationReport> {
  if (!canSearchText(report)) return report;
  if (deps.signal?.aborted) throw new AbortError();

  const mark = deps.ledger.mark();
  if (!deps.ledger.canRequest("search")) {
    return applySearch(
      report,
      deps,
      { status: "unavailable", matches: 0 },
      [
        {
          code: "rate_limited",
          message: "Text search was not attempted because the search quota is exhausted.",
          scope: "text_search",
        },
      ],
      deps.ledger.summarySince(mark),
    );
  }

  const result = await deps.client.searchIssues(
    textSearchQuery(report.issue.ref),
    30,
    1,
    deps.signal,
  );
  const added = deps.ledger.summarySince(mark);

  if (!result.ok) {
    return applySearch(
      report,
      deps,
      { status: "unavailable", matches: 0 },
      [
        result.error.code === "rate_limited"
          ? {
              code: "rate_limited",
              message: "Text search stopped at the API rate limit.",
              scope: "text_search",
            }
          : {
              code: "search_unavailable",
              message: "The optional text search failed.",
              scope: "text_search",
            },
      ],
      added,
    );
  }

  const seen = new Set(report.relatedPullRequests.map((pr) => pr.identity));
  const newItems: RelatedPullRequest[] = [];
  for (const item of result.value.items) {
    if (!item.isPullRequest) continue;
    const related = textualRelated(item, report.issue.ref);
    if (seen.has(related.identity)) continue;
    seen.add(related.identity);
    newItems.push(related);
  }
  const textualCount =
    report.relatedPullRequests.filter((pr) => pr.relationship === "textual").length +
    newItems.length;

  return applySearch(
    report,
    deps,
    { status: textualCount > 0 ? "matches" : "no_hits", matches: textualCount },
    result.value.incomplete
      ? [
          {
            code: "search_incomplete",
            message: "GitHub reported incomplete text-search results.",
            scope: "text_search",
          },
        ]
      : [],
    added,
    newItems,
  );
}
