import {
  buildReport,
  type InvestigationReport,
  type InvestigationScope,
  type IssueSummary,
  type RelatedPullRequest,
  type ReportInput,
  type TextSearchStatus,
} from "@issuelore/engine";

export function makeScope(overrides: Partial<InvestigationScope> = {}): InvestigationScope {
  return {
    timelineEventsRead: 12,
    timelinePagesRead: 1,
    timelineTruncated: false,
    timelineComplete: true,
    enrichedPullRequests: 0,
    enrichmentLimit: 8,
    unsearchedWork: ["Unlinked work"],
    textSearch: { status: "not_requested", matches: 0 },
    ...overrides,
  };
}

export function makeTextSearch(
  status: TextSearchStatus,
  matches = 0,
): InvestigationScope["textSearch"] {
  return { status, matches };
}

export function makeRelated(overrides: Partial<RelatedPullRequest> = {}): RelatedPullRequest {
  const number = overrides.number ?? 10;
  return {
    identity: `o/r#${number}`,
    repo: { owner: "o", repo: "r" },
    number,
    title: `Pull request ${number}`,
    author: "contributor",
    url: `https://github.com/o/r/pull/${number}`,
    lifecycle: "merged",
    lifecycleReason: "Merged at 2026-12-09.",
    relationship: "linked",
    relevance: "implementation",
    relevanceReason: "Source files changed (2 source, 0 documentation of 2 files).",
    createdAt: "2026-12-01T00:00:00Z",
    mergedAt: "2026-12-09T00:00:00Z",
    closedAt: "2026-12-09T00:00:00Z",
    draft: false,
    files: { total: 2, source: 2, docs: 0, tests: 0, meta: 0, other: 0 },
    filesTruncated: false,
    evidence: [
      {
        claim: "Cross-referenced in the issue timeline.",
        tier: "E1",
        refs: [{ kind: "html", url: `https://github.com/o/r/pull/${number}` }],
      },
    ],
    confidence: "likely",
    ...overrides,
  };
}

export function makeIssue(overrides: Partial<IssueSummary> = {}): IssueSummary {
  return {
    ref: { owner: "o", repo: "r", number: 1 },
    title: "Issue title",
    state: "open",
    stateReason: null,
    labels: ["bug"],
    author: "reporter",
    authorAssociation: "NONE",
    createdAt: "2025-01-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    closedAt: null,
    comments: 2,
    htmlUrl: "https://github.com/o/r/issues/1",
    locked: false,
    isPullRequest: false,
    mentionedIssues: [],
    ...overrides,
  };
}

const base: ReportInput = {
  engineVersion: "0.1.0",
  investigationId: "test",
  analysisTimestamp: "2026-12-21T12:00:00.000Z",
  subjectKind: "issue",
  input: {
    original: "https://github.com/o/r/issues/1",
    canonical: "https://github.com/o/r/issues/1",
    ref: { owner: "o", repo: "r", number: 1 },
  },
  status: "complete",
  dataOrigin: "network",
  issue: makeIssue(),
  repository: {
    ref: { owner: "o", repo: "r" },
    fullName: "o/r",
    htmlUrl: "https://github.com/o/r",
    description: "test repository",
    stars: 1234,
    forks: 56,
    openIssues: 7,
    defaultBranch: "main",
    archived: false,
    hasIssues: true,
    pushedAt: "2026-12-01T00:00:00Z",
    license: "MIT",
    ownerType: "User",
  },
  relatedPullRequests: [],
  partialSignals: [],
  history: [],
  resources: {
    contributing: null,
    pullRequestTemplate: null,
    documentedCommands: [],
    status: {
      communityProfile: "found",
      contributing: "not_found",
      pullRequestTemplate: "not_found",
    },
  },
  activity: {
    mergedPullRequestsLast90Days: 12,
    windowStart: "2026-09-22",
    incomplete: false,
    unavailableReason: null,
  },
  scope: makeScope(),
  limitations: [],
  rateLimit: [
    {
      resource: "core",
      limit: 60,
      remaining: 42,
      used: 18,
      resetAt: "2026-12-21T13:00:00Z",
      observedAt: "2026-12-21T12:00:00Z",
    },
  ],
  requests: {
    total: 10,
    core: 9,
    search: 1,
    byPurpose: { repo: 1, issue: 1, timeline: 1 },
    retries: 0,
    redirects: 0,
    conditional: 0,
    cacheHits: 0,
    successful: 10,
    notModified: 0,
    failed: 0,
    lastResponseAt: "2026-12-21T12:00:00.000Z",
  },
};

export function makeReport(overrides: Partial<ReportInput> = {}): InvestigationReport {
  return buildReport({ ...base, ...overrides });
}

export function makeReportFor(
  title: string,
  overrides: Partial<ReportInput> = {},
): InvestigationReport {
  return makeReport({ ...overrides, issue: { ...(overrides.issue ?? base.issue), title } });
}

export function makeNumberedReport(number: number, title = `Issue ${number}`): InvestigationReport {
  const url = `https://github.com/o/r/issues/${number}`;
  return makeReport({
    input: { original: url, canonical: url, ref: { owner: "o", repo: "r", number } },
    issue: { ...base.issue, ref: { owner: "o", repo: "r", number }, title, htmlUrl: url },
    relatedPullRequests: [makeRelated({ number: number + 100 })],
  });
}
