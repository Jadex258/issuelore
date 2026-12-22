export type {
  ActivitySummary,
  Confidence,
  ContributionResources,
  DataOrigin,
  Evidence,
  EvidenceRef,
  EvidenceTier,
  FileSummary,
  HistoryEntry,
  HistoryKind,
  InvestigationReport,
  InvestigationScope,
  InvestigationStatus,
  IssueRef,
  IssueSummary,
  LifecycleState,
  Limitation,
  LimitationCode,
  PartialSignalView,
  ProgressEvent,
  ProgressStage,
  PullRequestRef,
  RateLimitSnapshot,
  RelatedPullRequest,
  Relevance,
  Relationship,
  RepoRef,
  RepositorySummary,
  RequestCounts,
  ResourceLink,
  ResourceStatus,
  SubjectKind,
  TextSearchStatus,
} from "./domain/types";

export {
  issueKey,
  isValidSegment,
  parseRepositoryApiUrl,
  pullRequestIdentity,
  repoKey,
  sameRepo,
} from "./domain/identity";
export { parseIssueInput, type InputKind, type ParsedIssueInput } from "./url/parse-issue-input";
export {
  API_ORIGIN,
  API_VERSION,
  apiUrl,
  assertAllowedApiUrl,
  endpoints,
} from "./github/endpoints";
export {
  AbortError,
  GithubError,
  InputError,
  isAbortError,
  type GithubErrorCode,
  type InputErrorCode,
} from "./errors";
export { RestGithubClient, type Clock, type RestClientOptions } from "./github/rest-client";
export { MemoryResponseCache, type CacheEntry } from "./github/cache";
export {
  BudgetLedger,
  getHeader,
  readRateLimit,
  readRetryAfter,
  type RequestPurpose,
  type RequestRecord,
} from "./github/rate-limit";
export type { GithubClient, Paged, RawContent, Result } from "./github/client";
export type { HttpRequest, HttpResponse, HttpTransport, Sleep } from "./http/transport";
export { readPages, type Page, type PagedRead } from "./github/pagination";
export {
  DEFAULT_MAX_ENRICHED_PULL_REQUESTS,
  DEFAULT_MAX_TIMELINE_PAGES,
  ENGINE_VERSION,
  HISTORY_LIMIT,
  investigateIssue,
  type InvestigationDeps,
} from "./investigate/orchestrator";
export { extractSameRepoMentions, MAX_MENTIONED_ISSUES } from "./investigate/mentions";
export {
  addTextSearch,
  canSearchText,
  mentionExcerpt,
  textSearchQuery,
  textualRelated,
  type TextSearchDeps,
} from "./investigate/text-search";
export { DISCLOSURES, buildReport, sortRelated, type ReportInput } from "./report/build";
export { deriveDataOrigin } from "./report/provenance";
export { escapeText, renderMarkdown } from "./report/markdown";
export { safeExternalUrl } from "./report/safe-link";
export {
  classifyPath,
  classifyRelevance,
  summarizeFiles,
  type PathClass,
  type RelevanceResult,
} from "./classify/relevance";
export {
  lifecycleFromPullRequest,
  lifecycleFromTimelineSource,
  type LifecycleResult,
} from "./classify/lifecycle";
export { detectPartialSignals, type PartialSignal } from "./classify/partial";
export { dedupeByIdentity, lifecyclePriority, relatedIdentity } from "./classify/relationship";
