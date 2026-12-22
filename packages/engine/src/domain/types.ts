export type RepoRef = { owner: string; repo: string };
export type IssueRef = RepoRef & { number: number };
export type PullRequestRef = { repo: RepoRef; number: number };

export type LifecycleState = "open" | "draft" | "merged" | "closed_unmerged" | "unknown";
export type Relevance =
  "implementation" | "documentation" | "mixed" | "test_only" | "meta" | "uncertain";
export type Relationship = "linked" | "textual";
export type Confidence = "confirmed" | "likely" | "uncertain";

export type EvidenceTier = "E1" | "E2" | "E3" | "E4";
export type EvidenceRef = {
  kind: "api" | "html" | "quote";
  url: string;
  quote?: string;
};
export type Evidence = {
  claim: string;
  tier: EvidenceTier;
  refs: EvidenceRef[];
};

export type IssueSummary = {
  ref: IssueRef;
  title: string;
  state: "open" | "closed";
  stateReason: string | null;
  labels: string[];
  author: string | null;
  authorAssociation: string | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  comments: number;
  htmlUrl: string;
  locked: boolean;
  isPullRequest: boolean;
  // Same-repository issue numbers clearly mentioned in a PR body. Empty for issues.
  mentionedIssues: number[];
};

export type RepositorySummary = {
  ref: RepoRef;
  fullName: string;
  htmlUrl: string;
  description: string | null;
  stars: number;
  forks: number;
  openIssues: number;
  defaultBranch: string;
  archived: boolean;
  hasIssues: boolean;
  pushedAt: string | null;
  license: string | null;
  ownerType: string | null;
};

export type FileSummary = {
  total: number;
  source: number;
  docs: number;
  tests: number;
  meta: number;
  other: number;
};

export type RelatedPullRequest = {
  identity: string;
  repo: RepoRef;
  number: number;
  title: string;
  author: string | null;
  url: string;
  lifecycle: LifecycleState;
  lifecycleReason: string;
  relationship: Relationship;
  relevance: Relevance;
  relevanceReason: string;
  createdAt: string | null;
  mergedAt: string | null;
  closedAt: string | null;
  draft: boolean;
  files: FileSummary | null;
  filesTruncated: boolean;
  evidence: Evidence[];
  confidence: Confidence;
};

export type HistoryKind =
  | "cross_reference"
  | "comment"
  | "closed"
  | "reopened"
  | "assigned"
  | "unassigned"
  | "labeled"
  | "milestoned"
  | "commit_reference"
  | "other";

export type HistoryEntry = {
  at: string;
  kind: HistoryKind;
  summary: string;
  actor: string | null;
  url: string | null;
  quote?: string;
};

export type ResourceLink = {
  label: string;
  path: string;
  url: string;
  excerpt?: string;
};

export type ResourceStatus = "found" | "not_found" | "unavailable";

export type ContributionResources = {
  contributing: ResourceLink | null;
  pullRequestTemplate: ResourceLink | null;
  documentedCommands: ResourceLink[];
  status: {
    communityProfile: ResourceStatus;
    contributing: ResourceStatus;
    pullRequestTemplate: ResourceStatus;
  };
};

export type ActivitySummary = {
  mergedPullRequestsLast90Days: number | null;
  windowStart: string;
  incomplete: boolean;
  unavailableReason: string | null;
};

export type LimitationCode =
  | "timeline_truncated"
  | "timeline_incomplete"
  | "files_truncated"
  | "files_unavailable"
  | "resource_unavailable"
  | "rate_limited"
  | "search_unavailable"
  | "search_incomplete"
  | "malformed_response"
  | "redirect_rejected"
  | "input_is_pull_request"
  | "history_truncated"
  | "offline";

export type Limitation = {
  code: LimitationCode;
  message: string;
  scope: string;
};

export type RateLimitSnapshot = {
  resource: string;
  limit: number | null;
  remaining: number | null;
  used: number | null;
  resetAt: string | null;
  observedAt: string;
};

export type RequestCounts = {
  total: number;
  core: number;
  search: number;
  byPurpose: Record<string, number>;
  retries: number;
  redirects: number;
  conditional: number;
  cacheHits: number;
  // Null means the saved report predates outcome recording. It is never zero.
  successful: number | null;
  notModified: number | null;
  failed: number | null;
  lastResponseAt: string | null;
};

export type DataOrigin = "network" | "cache" | "mixed" | "unknown";

export type InvestigationStatus = "complete" | "partial";
export type SubjectKind = "issue" | "pull_request";

export type PartialSignalView = {
  kind: "merged_implementation_on_open_issue";
  message: string;
  pullRequests: string[];
  needsHumanReview: boolean;
};

export type TextSearchStatus =
  "not_recorded" | "not_requested" | "not_eligible" | "no_hits" | "matches" | "unavailable";

export type InvestigationScope = {
  timelineEventsRead: number;
  timelinePagesRead: number;
  timelineTruncated: boolean;
  timelineComplete: boolean;
  enrichedPullRequests: number;
  enrichmentLimit: number;
  unsearchedWork: string[];
  textSearch: { status: TextSearchStatus; matches: number };
};

export type InvestigationReport = {
  schemaVersion: 1;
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
  disclosure: {
    mergedDoesNotMeanFixed: string;
    missingDoesNotProveAbsence: string;
    closedDoesNotProveFix: string;
  };
};

export type ProgressStage = "resolve" | "timeline" | "pull_requests" | "resources" | "activity";
export type ProgressEvent = {
  stage: ProgressStage;
  status: "started" | "completed" | "failed" | "skipped";
  detail?: string;
};
