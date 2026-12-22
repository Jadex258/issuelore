import {
  deriveDataOrigin,
  isValidSegment,
  parseIssueInput,
  safeExternalUrl,
  type ActivitySummary,
  type ContributionResources,
  type Evidence,
  type HistoryEntry,
  type HistoryKind,
  type InvestigationReport,
  type IssueRef,
  type IssueSummary,
  type LifecycleState,
  type Limitation,
  type PartialSignalView,
  type RateLimitSnapshot,
  type RelatedPullRequest,
  type Relevance,
  type Relationship,
  type RepoRef,
  type RepositorySummary,
  type RequestCounts,
  type ResourceLink,
  type ResourceStatus,
} from "@issuelore/engine";

class InvalidReport extends Error {}

type Json = Record<string, unknown>;

function fail(reason: string): never {
  throw new InvalidReport(reason);
}

function record(value: unknown, path: string): Json {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    fail(`${path} is not an object`);
  return value as Json;
}

function array(value: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) fail(`${path} is not a bounded array`);
  return value;
}

function text(value: unknown, path: string, max = 20_000): string {
  if (typeof value !== "string" || value.length > max) fail(`${path} is not bounded text`);
  return value;
}

function nullableText(value: unknown, path: string, max: number): string | null {
  if (value === null) return null;
  return text(value, path, max);
}

function bool(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") fail(`${path} is not a boolean`);
  return value;
}

function integer(value: unknown, path: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    fail(`${path} is not a bounded integer`);
  }
  return value;
}

function nullableInteger(value: unknown, path: string): number | null {
  if (value === null) return null;
  return integer(value, path);
}

function oneOf<T extends string>(value: unknown, path: string, options: readonly T[]): T {
  if (typeof value !== "string" || !options.includes(value as T))
    fail(`${path} is not a supported value`);
  return value as T;
}

function isoDate(value: unknown, path: string): string {
  const raw = text(value, path, 100);
  if (Number.isNaN(Date.parse(raw))) fail(`${path} is not a date`);
  return raw;
}

function nullableIsoDate(value: unknown, path: string): string | null {
  if (value === null) return null;
  return isoDate(value, path);
}

function githubUrl(value: unknown, path: string): string {
  const raw = text(value, path, 2000);
  const safe = safeExternalUrl(raw);
  if (!safe) fail(`${path} is not a safe GitHub URL`);
  return safe;
}

function nullableGithubUrl(value: unknown, path: string): string | null {
  if (value === null) return null;
  return githubUrl(value, path);
}

function repoRef(value: unknown, path: string): RepoRef {
  const json = record(value, path);
  const owner = text(json.owner, `${path}.owner`, 100);
  const repo = text(json.repo, `${path}.repo`, 100);
  if (!isValidSegment(owner) || !isValidSegment(repo)) fail(`${path} has an invalid repository`);
  return { owner, repo };
}

function issueRef(value: unknown, path: string): IssueRef {
  const json = record(value, path);
  const ref = repoRef(json, path);
  return { ...ref, number: integer(json.number, `${path}.number`, 1) };
}

const LIFECYCLES: readonly LifecycleState[] = [
  "open",
  "draft",
  "merged",
  "closed_unmerged",
  "unknown",
];
const RELEVANCES: readonly Relevance[] = [
  "implementation",
  "documentation",
  "mixed",
  "test_only",
  "meta",
  "uncertain",
];
const RELATIONSHIPS: readonly Relationship[] = ["linked", "textual"];
const HISTORY_KINDS: readonly HistoryKind[] = [
  "cross_reference",
  "comment",
  "closed",
  "reopened",
  "assigned",
  "unassigned",
  "labeled",
  "milestoned",
  "commit_reference",
  "other",
];
const RESOURCE_STATUSES: readonly ResourceStatus[] = ["found", "not_found", "unavailable"];

function validateEvidence(value: unknown, path: string): Evidence {
  const json = record(value, path);
  const tier = oneOf(json.tier, `${path}.tier`, ["E1", "E2", "E3", "E4"] as const);
  const refs = array(json.refs, `${path}.refs`, 50).map((item, index) => {
    const ref = record(item, `${path}.refs[${index}]`);
    const kind = oneOf(ref.kind, `${path}.refs[${index}].kind`, ["api", "html", "quote"] as const);
    const url = githubUrl(ref.url, `${path}.refs[${index}].url`);
    if (ref.quote === undefined) return { kind, url };
    return { kind, url, quote: text(ref.quote, `${path}.refs[${index}].quote`, 2000) };
  });
  if (refs.length === 0) fail(`${path} has no reference`);
  return { claim: text(json.claim, `${path}.claim`, 5000), tier, refs };
}

function validateFileSummary(value: unknown, path: string) {
  const json = record(value, path);
  const summary = {
    total: integer(json.total, `${path}.total`),
    source: integer(json.source, `${path}.source`),
    docs: integer(json.docs, `${path}.docs`),
    tests: integer(json.tests, `${path}.tests`),
    meta: integer(json.meta, `${path}.meta`),
    other: integer(json.other, `${path}.other`),
  };
  if (
    summary.total !==
    summary.source + summary.docs + summary.tests + summary.meta + summary.other
  ) {
    fail(`${path} counts do not add up`);
  }
  return summary;
}

function validateRelated(value: unknown, path: string): RelatedPullRequest {
  const json = record(value, path);
  const repo = repoRef(json.repo, `${path}.repo`);
  const number = integer(json.number, `${path}.number`, 1);
  const identity = text(json.identity, `${path}.identity`, 300);
  if (identity.toLowerCase() !== `${repo.owner}/${repo.repo}#${number}`.toLowerCase()) {
    fail(`${path}.identity does not match its repository and number`);
  }
  const evidence = array(json.evidence, `${path}.evidence`, 100).map((item, index) =>
    validateEvidence(item, `${path}.evidence[${index}]`),
  );
  if (evidence.length === 0) fail(`${path} has no evidence`);
  return {
    identity,
    repo,
    number,
    title: text(json.title, `${path}.title`),
    author: nullableText(json.author, `${path}.author`, 200),
    url: githubUrl(json.url, `${path}.url`),
    lifecycle: oneOf(json.lifecycle, `${path}.lifecycle`, LIFECYCLES),
    lifecycleReason: text(json.lifecycleReason, `${path}.lifecycleReason`, 2000),
    relationship: oneOf(json.relationship, `${path}.relationship`, RELATIONSHIPS),
    relevance: oneOf(json.relevance, `${path}.relevance`, RELEVANCES),
    relevanceReason: text(json.relevanceReason, `${path}.relevanceReason`, 2000),
    createdAt: nullableIsoDate(json.createdAt, `${path}.createdAt`),
    mergedAt: nullableIsoDate(json.mergedAt, `${path}.mergedAt`),
    closedAt: nullableIsoDate(json.closedAt, `${path}.closedAt`),
    draft: bool(json.draft, `${path}.draft`),
    files: json.files === null ? null : validateFileSummary(json.files, `${path}.files`),
    filesTruncated: bool(json.filesTruncated, `${path}.filesTruncated`),
    evidence,
    confidence: oneOf(json.confidence, `${path}.confidence`, [
      "confirmed",
      "likely",
      "uncertain",
    ] as const),
  };
}

function validateHistory(value: unknown, path: string): HistoryEntry {
  const json = record(value, path);
  const entry: HistoryEntry = {
    at: isoDate(json.at, `${path}.at`),
    kind: oneOf(json.kind, `${path}.kind`, HISTORY_KINDS),
    summary: text(json.summary, `${path}.summary`, 5000),
    actor: nullableText(json.actor, `${path}.actor`, 200),
    url: nullableGithubUrl(json.url, `${path}.url`),
  };
  if (json.quote !== undefined) entry.quote = text(json.quote, `${path}.quote`, 2000);
  return entry;
}

function validateResource(value: unknown, path: string): ResourceLink | null {
  if (value === null) return null;
  const json = record(value, path);
  const item: ResourceLink = {
    label: text(json.label, `${path}.label`, 100),
    path: text(json.path, `${path}.path`, 1000),
    url: githubUrl(json.url, `${path}.url`),
  };
  if (json.excerpt !== undefined) item.excerpt = text(json.excerpt, `${path}.excerpt`, 2000);
  return item;
}

function validateResources(value: unknown): ContributionResources {
  const json = record(value, "resources");
  const status = record(json.status, "resources.status");
  const documented = array(json.documentedCommands, "resources.documentedCommands", 20).map(
    (item, index) => {
      const link = validateResource(item, `resources.documentedCommands[${index}]`);
      if (!link) fail("documented command cannot be null");
      return link;
    },
  );
  return {
    contributing: validateResource(json.contributing, "resources.contributing"),
    pullRequestTemplate: validateResource(
      json.pullRequestTemplate,
      "resources.pullRequestTemplate",
    ),
    documentedCommands: documented,
    status: {
      communityProfile: oneOf(
        status.communityProfile,
        "resources.status.communityProfile",
        RESOURCE_STATUSES,
      ),
      contributing: oneOf(status.contributing, "resources.status.contributing", RESOURCE_STATUSES),
      pullRequestTemplate: oneOf(
        status.pullRequestTemplate,
        "resources.status.pullRequestTemplate",
        RESOURCE_STATUSES,
      ),
    },
  };
}

function validateActivity(value: unknown): ActivitySummary | null {
  if (value === null) return null;
  const json = record(value, "activity");
  return {
    mergedPullRequestsLast90Days: nullableInteger(
      json.mergedPullRequestsLast90Days,
      "activity.mergedPullRequestsLast90Days",
    ),
    windowStart: text(json.windowStart, "activity.windowStart", 40),
    incomplete: bool(json.incomplete, "activity.incomplete"),
    unavailableReason: nullableText(json.unavailableReason, "activity.unavailableReason", 100),
  };
}

function validatePartialSignal(value: unknown, path: string): PartialSignalView {
  const json = record(value, path);
  return {
    kind: oneOf(json.kind, `${path}.kind`, ["merged_implementation_on_open_issue"] as const),
    message: text(json.message, `${path}.message`, 2000),
    pullRequests: array(json.pullRequests, `${path}.pullRequests`, 100).map((item, index) =>
      text(item, `${path}.pullRequests[${index}]`, 300),
    ),
    needsHumanReview: bool(json.needsHumanReview, `${path}.needsHumanReview`),
  };
}

const LIMITATION_CODES: readonly Limitation["code"][] = [
  "timeline_truncated",
  "timeline_incomplete",
  "files_truncated",
  "files_unavailable",
  "resource_unavailable",
  "rate_limited",
  "search_unavailable",
  "search_incomplete",
  "malformed_response",
  "redirect_rejected",
  "input_is_pull_request",
  "history_truncated",
  "offline",
];

function validateLimitations(value: unknown): Limitation[] {
  return array(value, "limitations", 100).map((item, index) => {
    const json = record(item, `limitations[${index}]`);
    return {
      code: oneOf(json.code, `limitations[${index}].code`, LIMITATION_CODES),
      message: text(json.message, `limitations[${index}].message`, 2000),
      scope: text(json.scope, `limitations[${index}].scope`, 500),
    };
  });
}

function validateRateLimits(value: unknown): RateLimitSnapshot[] {
  return array(value, "rateLimit", 20).map((item, index) => {
    const json = record(item, `rateLimit[${index}]`);
    return {
      resource: text(json.resource, `rateLimit[${index}].resource`, 50),
      limit: nullableInteger(json.limit, `rateLimit[${index}].limit`),
      remaining: nullableInteger(json.remaining, `rateLimit[${index}].remaining`),
      used: nullableInteger(json.used, `rateLimit[${index}].used`),
      resetAt: nullableIsoDate(json.resetAt, `rateLimit[${index}].resetAt`),
      observedAt: isoDate(json.observedAt, `rateLimit[${index}].observedAt`),
    };
  });
}

function validateRequests(value: unknown): RequestCounts {
  const json = record(value, "requests");
  const byPurposeJson = record(json.byPurpose, "requests.byPurpose");
  const byPurpose: Record<string, number> = {};
  const keys = Object.keys(byPurposeJson);
  if (keys.length > 50) fail("requests.byPurpose has too many keys");
  for (const key of keys) byPurpose[key] = integer(byPurposeJson[key], `requests.byPurpose.${key}`);
  return {
    total: integer(json.total, "requests.total"),
    core: integer(json.core, "requests.core"),
    search: integer(json.search, "requests.search"),
    byPurpose,
    retries: integer(json.retries, "requests.retries"),
    redirects: integer(json.redirects, "requests.redirects"),
    conditional: integer(json.conditional, "requests.conditional"),
    cacheHits: integer(json.cacheHits, "requests.cacheHits"),
    // Older saved reports predate these fields. Null means "not recorded",
    // never zero.
    successful:
      json.successful === undefined
        ? null
        : nullableInteger(json.successful, "requests.successful"),
    notModified:
      json.notModified === undefined
        ? null
        : nullableInteger(json.notModified, "requests.notModified"),
    failed: json.failed === undefined ? null : nullableInteger(json.failed, "requests.failed"),
    lastResponseAt:
      json.lastResponseAt === undefined
        ? null
        : nullableIsoDate(json.lastResponseAt, "requests.lastResponseAt"),
  };
}

function checkRequestConsistency(requests: RequestCounts): void {
  if (requests.core + requests.search !== requests.total)
    fail("core plus search does not equal total");
  if (requests.conditional > requests.total) fail("conditional requests exceed attempts");
  if (requests.redirects > requests.total) fail("redirects exceed attempts");
  if (requests.retries > requests.total) fail("retries exceed attempts");
  const outcomes = [requests.successful, requests.notModified, requests.failed];
  const known = outcomes.filter((value): value is number => value !== null);
  if (known.reduce((sum, value) => sum + value, 0) > requests.total) {
    fail("outcome counts exceed attempts");
  }
  if (requests.total === 0 && known.some((value) => value > 0)) {
    fail("outcomes recorded without attempts");
  }
  for (const value of known) {
    if (value > requests.total) fail("an outcome exceeds attempts");
  }
}

const TEXT_SEARCH_STATUSES = [
  "not_recorded",
  "not_requested",
  "not_eligible",
  "no_hits",
  "matches",
  "unavailable",
] as const;

function validateScope(value: unknown) {
  const json = record(value, "scope");
  const textSearch =
    json.textSearch === undefined
      ? { status: "not_recorded" as const, matches: 0 }
      : (() => {
          const item = record(json.textSearch, "scope.textSearch");
          return {
            status: oneOf(item.status, "scope.textSearch.status", TEXT_SEARCH_STATUSES),
            matches: integer(item.matches, "scope.textSearch.matches"),
          };
        })();
  return {
    timelineEventsRead: integer(json.timelineEventsRead, "scope.timelineEventsRead"),
    timelinePagesRead: integer(json.timelinePagesRead, "scope.timelinePagesRead"),
    timelineTruncated: bool(json.timelineTruncated, "scope.timelineTruncated"),
    timelineComplete: bool(json.timelineComplete, "scope.timelineComplete"),
    enrichedPullRequests: integer(json.enrichedPullRequests, "scope.enrichedPullRequests"),
    enrichmentLimit: integer(json.enrichmentLimit, "scope.enrichmentLimit"),
    unsearchedWork: array(json.unsearchedWork, "scope.unsearchedWork", 50).map((item, index) =>
      text(item, `scope.unsearchedWork[${index}]`, 1000),
    ),
    textSearch,
  };
}

function validateIssue(value: unknown): IssueSummary {
  const json = record(value, "issue");
  return {
    ref: issueRef(json.ref, "issue.ref"),
    title: text(json.title, "issue.title"),
    state: oneOf(json.state, "issue.state", ["open", "closed"] as const),
    stateReason: nullableText(json.stateReason, "issue.stateReason", 500),
    labels: array(json.labels, "issue.labels", 100).map((item, index) =>
      text(item, `issue.labels[${index}]`, 200),
    ),
    author: nullableText(json.author, "issue.author", 200),
    authorAssociation: nullableText(json.authorAssociation, "issue.authorAssociation", 50),
    createdAt: isoDate(json.createdAt, "issue.createdAt"),
    updatedAt: isoDate(json.updatedAt, "issue.updatedAt"),
    closedAt: nullableIsoDate(json.closedAt, "issue.closedAt"),
    comments: integer(json.comments, "issue.comments"),
    htmlUrl: githubUrl(json.htmlUrl, "issue.htmlUrl"),
    locked: bool(json.locked, "issue.locked"),
    isPullRequest: bool(json.isPullRequest, "issue.isPullRequest"),
    mentionedIssues:
      json.mentionedIssues === undefined
        ? []
        : array(json.mentionedIssues, "issue.mentionedIssues", 10).map((item, index) =>
            integer(item, `issue.mentionedIssues[${index}]`, 1),
          ),
  };
}

function validateRepository(value: unknown): RepositorySummary {
  const json = record(value, "repository");
  return {
    ref: repoRef(json.ref, "repository.ref"),
    fullName: text(json.fullName, "repository.fullName", 300),
    htmlUrl: githubUrl(json.htmlUrl, "repository.htmlUrl"),
    description: nullableText(json.description, "repository.description", 2000),
    stars: integer(json.stars, "repository.stars"),
    forks: integer(json.forks, "repository.forks"),
    openIssues: integer(json.openIssues, "repository.openIssues"),
    defaultBranch: text(json.defaultBranch, "repository.defaultBranch", 200),
    archived: bool(json.archived, "repository.archived"),
    hasIssues: bool(json.hasIssues, "repository.hasIssues"),
    pushedAt: nullableIsoDate(json.pushedAt, "repository.pushedAt"),
    license: nullableText(json.license, "repository.license", 100),
    ownerType: nullableText(json.ownerType, "repository.ownerType", 100),
  };
}

function validateInput(value: unknown) {
  const json = record(value, "input");
  const ref = issueRef(json.ref, "input.ref");
  const canonical = text(json.canonical, "input.canonical", 500);
  if (!canonical.startsWith("https://github.com/")) fail("input.canonical is not a GitHub URL");
  if (canonical.includes("?") || canonical.includes("#"))
    fail("input.canonical carries query or fragment text");
  let parsed;
  try {
    parsed = parseIssueInput(canonical);
  } catch {
    fail("input.canonical is not a supported issue URL");
  }
  if (
    parsed.ref.owner.toLowerCase() !== ref.owner.toLowerCase() ||
    parsed.ref.repo.toLowerCase() !== ref.repo.toLowerCase() ||
    parsed.ref.number !== ref.number
  ) {
    fail("input.canonical does not match input.ref");
  }
  text(json.original, "input.original", 500);
  return { original: canonical, canonical, ref };
}

/**
 * Runtime validation of a stored report. Every field the UI, Markdown export or
 * deduplication reads is checked and reconstructed. Unknown or unsupported data
 * is rejected rather than cast.
 */
export function validateStoredReport(value: unknown): InvestigationReport | null {
  try {
    const json = record(value, "report");
    if (json.schemaVersion !== 1) fail("unsupported schema version");
    const input = validateInput(json.input);
    const issue = validateIssue(json.issue);
    const repository = validateRepository(json.repository);
    if (
      issue.ref.owner.toLowerCase() !== input.ref.owner.toLowerCase() ||
      issue.ref.repo.toLowerCase() !== input.ref.repo.toLowerCase() ||
      issue.ref.number !== input.ref.number
    ) {
      fail("issue reference does not match the input");
    }
    if (
      repository.ref.owner.toLowerCase() !== issue.ref.owner.toLowerCase() ||
      repository.ref.repo.toLowerCase() !== issue.ref.repo.toLowerCase()
    ) {
      fail("repository reference does not match the issue");
    }
    const disclosure = record(json.disclosure, "disclosure");
    const requests = validateRequests(json.requests);
    checkRequestConsistency(requests);
    const derivedOrigin = deriveDataOrigin(requests);
    const dataOrigin =
      json.dataOrigin === undefined
        ? derivedOrigin
        : oneOf(json.dataOrigin, "dataOrigin", ["network", "cache", "mixed", "unknown"] as const);
    if (dataOrigin !== derivedOrigin) fail("stored data origin contradicts the request totals");
    const report: InvestigationReport = {
      schemaVersion: 1,
      engineVersion: text(json.engineVersion, "engineVersion", 50),
      investigationId: text(json.investigationId, "investigationId", 200),
      analysisTimestamp: isoDate(json.analysisTimestamp, "analysisTimestamp"),
      subjectKind: oneOf(json.subjectKind, "subjectKind", ["issue", "pull_request"] as const),
      input,
      status: oneOf(json.status, "status", ["complete", "partial"] as const),
      dataOrigin,
      issue,
      repository,
      relatedPullRequests: array(json.relatedPullRequests, "relatedPullRequests", 500).map(
        (item, index) => validateRelated(item, `relatedPullRequests[${index}]`),
      ),
      partialSignals: array(json.partialSignals, "partialSignals", 20).map((item, index) =>
        validatePartialSignal(item, `partialSignals[${index}]`),
      ),
      history: array(json.history, "history", 1000).map((item, index) =>
        validateHistory(item, `history[${index}]`),
      ),
      resources: validateResources(json.resources),
      activity: validateActivity(json.activity),
      scope: validateScope(json.scope),
      limitations: validateLimitations(json.limitations),
      rateLimit: validateRateLimits(json.rateLimit),
      requests,
      disclosure: {
        mergedDoesNotMeanFixed: text(
          disclosure.mergedDoesNotMeanFixed,
          "disclosure.mergedDoesNotMeanFixed",
          500,
        ),
        missingDoesNotProveAbsence: text(
          disclosure.missingDoesNotProveAbsence,
          "disclosure.missingDoesNotProveAbsence",
          500,
        ),
        closedDoesNotProveFix: text(
          disclosure.closedDoesNotProveFix,
          "disclosure.closedDoesNotProveFix",
          500,
        ),
      },
    };
    const textualMatches = report.relatedPullRequests.filter(
      (pr) => pr.relationship === "textual",
    ).length;
    if (
      report.scope.textSearch.status === "matches" &&
      (report.scope.textSearch.matches !== textualMatches || textualMatches === 0)
    ) {
      fail("text search count does not match the listed textual pull requests");
    }
    return report;
  } catch {
    return null;
  }
}

/** Removes pasted query/fragment text before persistence. */
export function minimizeReport(report: InvestigationReport): InvestigationReport {
  return {
    ...report,
    input: { ...report.input, original: report.input.canonical },
  };
}
