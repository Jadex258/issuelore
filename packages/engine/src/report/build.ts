import { lifecyclePriority } from "../classify/relationship";
import type {
  ActivitySummary,
  ContributionResources,
  DataOrigin,
  Evidence,
  HistoryEntry,
  InvestigationReport,
  InvestigationScope,
  InvestigationStatus,
  IssueRef,
  IssueSummary,
  Limitation,
  PartialSignalView,
  RateLimitSnapshot,
  RelatedPullRequest,
  RepositorySummary,
  RequestCounts,
  SubjectKind,
} from "../domain/types";
import { safeExternalUrl } from "./safe-link";

export type ReportInput = {
  engineVersion: string;
  investigationId: string;
  analysisTimestamp: string;
  subjectKind: SubjectKind;
  input: { original: string; canonical: string; ref: IssueRef };
  status: InvestigationStatus;
  dataOrigin: DataOrigin;
  issue: IssueSummary;
  repository: RepositorySummary;
  relatedPullRequests: RelatedPullRequest[];
  partialSignals: PartialSignalView[];
  history: HistoryEntry[];
  resources: ContributionResources;
  activity: ActivitySummary | null;
  scope: InvestigationScope;
  limitations: Limitation[];
  rateLimit: RateLimitSnapshot[];
  requests: RequestCounts;
};

export const DISCLOSURES = {
  mergedDoesNotMeanFixed: "Merged does not mean the issue is fixed.",
  missingDoesNotProveAbsence: "Missing results do not prove no work exists.",
  closedDoesNotProveFix: "A closed issue does not prove a fix exists.",
} as const;

function sanitizeEvidence(entry: Evidence): Evidence | null {
  const refs = entry.refs.flatMap((ref) => {
    const url = safeExternalUrl(ref.url);
    return url ? [{ ...ref, url }] : [];
  });
  if (refs.length === 0) return null;
  return { ...entry, refs };
}

function sanitizeRelated(pr: RelatedPullRequest): RelatedPullRequest | null {
  const url = safeExternalUrl(pr.url);
  if (!url) return null;
  const evidence = pr.evidence
    .map(sanitizeEvidence)
    .filter((entry): entry is Evidence => entry !== null);
  if (evidence.length === 0) return null;
  return { ...pr, url, evidence };
}

export function sortRelated(prs: readonly RelatedPullRequest[]): RelatedPullRequest[] {
  return [...prs].sort(
    (a, b) =>
      lifecyclePriority(a.lifecycle) - lifecyclePriority(b.lifecycle) ||
      a.repo.owner.localeCompare(b.repo.owner) ||
      a.repo.repo.localeCompare(b.repo.repo) ||
      a.number - b.number,
  );
}

export function buildReport(input: ReportInput): InvestigationReport {
  const sanitized = input.relatedPullRequests.map(sanitizeRelated);
  const omitted = sanitized.filter((item) => item === null).length;
  const related = sortRelated(
    sanitized.filter((item): item is RelatedPullRequest => item !== null),
  );
  const limitations = [...input.limitations];
  if (omitted > 0) {
    limitations.push({
      code: "resource_unavailable",
      message:
        omitted === 1
          ? "1 related pull request had no usable evidence and was omitted. Its state is unknown instead of being shown as fact."
          : `${omitted} related pull requests had no usable evidence and were omitted. Their state is unknown instead of being shown as fact.`,
      scope: "related",
    });
  }
  const history = input.history.map((entry) => ({
    ...entry,
    url: entry.url === null ? null : (safeExternalUrl(entry.url) ?? null),
  }));
  const textualMatches = related.filter((pr) => pr.relationship === "textual").length;
  const textSearch =
    input.scope.textSearch?.status === "matches" &&
    input.scope.textSearch.matches !== textualMatches
      ? {
          status: textualMatches > 0 ? ("matches" as const) : ("no_hits" as const),
          matches: textualMatches,
        }
      : input.scope.textSearch;
  const scope = { ...input.scope, textSearch };

  return {
    schemaVersion: 1,
    engineVersion: input.engineVersion,
    investigationId: input.investigationId,
    analysisTimestamp: input.analysisTimestamp,
    subjectKind: input.subjectKind,
    input: input.input,
    status: input.status,
    dataOrigin: input.dataOrigin,
    issue: { ...input.issue, htmlUrl: safeExternalUrl(input.issue.htmlUrl) ?? input.issue.htmlUrl },
    repository: {
      ...input.repository,
      htmlUrl: safeExternalUrl(input.repository.htmlUrl) ?? input.repository.htmlUrl,
    },
    relatedPullRequests: related,
    partialSignals: input.partialSignals,
    history,
    resources: input.resources,
    activity: input.activity,
    scope,
    limitations: limitations.sort(
      (a, b) => a.code.localeCompare(b.code) || a.scope.localeCompare(b.scope),
    ),
    rateLimit: input.rateLimit,
    requests: input.requests,
    disclosure: DISCLOSURES,
  };
}
