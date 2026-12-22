import { isValidSegment, parseRepositoryApiUrl } from "../domain/identity";
import type { RepoRef } from "../domain/types";

export class GuardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GuardError";
  }
}

type Json = Record<string, unknown>;

function record(value: unknown, path: string): Json {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new GuardError(`${path} must be an object`);
  }
  return value as Json;
}

function array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new GuardError(`${path} must be an array`);
  return value;
}

function str(obj: Json, key: string, path: string): string {
  const value = obj[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new GuardError(`${path}.${key} must be a non-empty string`);
  }
  return value;
}

function strOrNull(obj: Json, key: string, path: string): string | null {
  const value = obj[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new GuardError(`${path}.${key} must be a string or null`);
  return value;
}

function optionalStr(obj: Json, key: string, path: string): string | null {
  const value = obj[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== "string")
    throw new GuardError(`${path}.${key} must be a string when present`);
  return value;
}

function mergeField(obj: Json, path: string): { at: string | null; known: boolean } {
  if (!("merged_at" in obj)) return { at: null, known: false };
  const value = obj.merged_at;
  if (value === null) return { at: null, known: true };
  if (typeof value === "string" && value.length > 0) return { at: value, known: true };
  throw new GuardError(`${path}.merged_at must be a timestamp or null`);
}

function num(obj: Json, key: string, path: string): number {
  const value = obj[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new GuardError(`${path}.${key} must be a finite number`);
  }
  return value;
}

function int(obj: Json, key: string, path: string): number {
  const value = num(obj, key, path);
  if (!Number.isInteger(value) || value < 0)
    throw new GuardError(`${path}.${key} must be a non-negative integer`);
  return value;
}

function bool(obj: Json, key: string, path: string, fallback: boolean): boolean {
  const value = obj[key];
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "boolean") throw new GuardError(`${path}.${key} must be a boolean`);
  return value;
}

function loginOf(value: unknown, path: string): string | null {
  if (value === null || value === undefined) return null;
  const user = record(value, path);
  return optionalStr(user, "login", path);
}

export type RepositoryPayload = {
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

export function parseRepositoryPayload(value: unknown): RepositoryPayload {
  const json = record(value, "repository");
  const license =
    json.license === null || json.license === undefined
      ? null
      : record(json.license, "repository.license");
  return {
    fullName: str(json, "full_name", "repository"),
    htmlUrl: str(json, "html_url", "repository"),
    description: strOrNull(json, "description", "repository"),
    stars: int(json, "stargazers_count", "repository"),
    forks: int(json, "forks_count", "repository"),
    openIssues: int(json, "open_issues_count", "repository"),
    defaultBranch: str(json, "default_branch", "repository"),
    archived: bool(json, "archived", "repository", false),
    hasIssues: bool(json, "has_issues", "repository", true),
    pushedAt: optionalStr(json, "pushed_at", "repository"),
    license: license ? optionalStr(license, "spdx_id", "repository.license") : null,
    ownerType:
      json.owner === undefined
        ? null
        : optionalStr(record(json.owner, "repository.owner"), "type", "repository.owner"),
  };
}

export type IssuePayload = {
  number: number;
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
  pullRequestMergedAt: string | null;
  pullRequestHtmlUrl: string | null;
  // Bounded copy for mention extraction. It is never stored in the report.
  body: string | null;
};

export function parseIssuePayload(value: unknown): IssuePayload {
  const json = record(value, "issue");
  const state = str(json, "state", "issue");
  if (state !== "open" && state !== "closed")
    throw new GuardError("issue.state must be open or closed");
  const labels = array(json.labels ?? [], "issue.labels").map((label, index) => {
    if (typeof label === "string") return label;
    return str(record(label, `issue.labels[${index}]`), "name", `issue.labels[${index}]`);
  });
  const pr =
    json.pull_request === undefined || json.pull_request === null
      ? null
      : record(json.pull_request, "issue.pull_request");
  const body = optionalStr(json, "body", "issue");
  return {
    number: int(json, "number", "issue"),
    title: str(json, "title", "issue"),
    state,
    stateReason: optionalStr(json, "state_reason", "issue"),
    labels,
    author: loginOf(json.user, "issue.user"),
    authorAssociation: optionalStr(json, "author_association", "issue"),
    createdAt: str(json, "created_at", "issue"),
    updatedAt: str(json, "updated_at", "issue"),
    closedAt: optionalStr(json, "closed_at", "issue"),
    comments: int(json, "comments", "issue"),
    htmlUrl: str(json, "html_url", "issue"),
    locked: bool(json, "locked", "issue", false),
    isPullRequest: pr !== null,
    pullRequestMergedAt: pr ? optionalStr(pr, "merged_at", "issue.pull_request") : null,
    pullRequestHtmlUrl: pr ? optionalStr(pr, "html_url", "issue.pull_request") : null,
    body: body === null ? null : body.slice(0, 100_000),
  };
}

export type TimelineSourceIssue = {
  repo: RepoRef;
  number: number;
  title: string;
  state: string;
  htmlUrl: string;
  mergedAt: string | null;
  mergedAtKnown: boolean;
  draft: boolean;
  isPullRequest: boolean;
  closedAt: string | null;
  createdAt: string | null;
  author: string | null;
};

export type TimelineEvent =
  | { event: "cross-referenced"; at: string; actor: string | null; source: TimelineSourceIssue }
  | {
      event: "commented";
      at: string;
      actor: string | null;
      body: string;
      authorAssociation: string | null;
      url: string | null;
    }
  | { event: "closed" | "reopened"; at: string; actor: string | null; stateReason: string | null }
  | { event: "assigned" | "unassigned"; at: string; actor: string | null; assignee: string | null }
  | { event: "labeled" | "unlabeled"; at: string; actor: string | null; label: string | null }
  | {
      event: "milestoned" | "demilestoned";
      at: string;
      actor: string | null;
      milestone: string | null;
    }
  | { event: "referenced" | "committed"; at: string; actor: string | null; sha: string | null }
  | { event: "other"; at: string; actor: string | null; name: string; detail: string | null };

export type TimelinePayload = { events: TimelineEvent[]; dropped: number; received: number };

function parseSourceIssue(value: unknown): TimelineSourceIssue | null {
  if (value === null || value === undefined) return null;
  try {
    const issue = record(value, "timeline.source.issue");
    const repo = parseRepositoryApiUrl(str(issue, "repository_url", "timeline.source.issue"));
    if (!repo) return null;
    const pr =
      issue.pull_request === undefined || issue.pull_request === null
        ? null
        : record(issue.pull_request, "timeline.source.issue.pull_request");
    const merge = pr
      ? mergeField(pr, "timeline.source.issue.pull_request")
      : { at: null, known: false };
    return {
      repo,
      number: int(issue, "number", "timeline.source.issue"),
      title: str(issue, "title", "timeline.source.issue"),
      state: str(issue, "state", "timeline.source.issue"),
      htmlUrl: str(issue, "html_url", "timeline.source.issue"),
      mergedAt: merge.at,
      mergedAtKnown: merge.known,
      draft: bool(issue, "draft", "timeline.source.issue", false),
      isPullRequest: pr !== null,
      closedAt: optionalStr(issue, "closed_at", "timeline.source.issue"),
      createdAt: optionalStr(issue, "created_at", "timeline.source.issue"),
      author: loginOf(issue.user, "timeline.source.issue.user"),
    };
  } catch {
    return null;
  }
}

export function parseTimelinePayload(value: unknown): TimelinePayload {
  const items = array(value, "timeline");
  const events: TimelineEvent[] = [];
  let dropped = 0;
  for (const [index, item] of items.entries()) {
    const path = `timeline[${index}]`;
    try {
      const json = record(item, path);
      const event = str(json, "event", path);
      const at = str(json, "created_at", path);
      const actor = loginOf(json.actor ?? json.user, `${path}.actor`);
      switch (event) {
        case "cross-referenced": {
          const source = record(json.source, `${path}.source`);
          const issue = parseSourceIssue(source.issue);
          if (!issue) {
            dropped++;
            continue;
          }
          events.push({ event, at, actor, source: issue });
          break;
        }
        case "commented":
          events.push({
            event,
            at,
            actor,
            body: optionalStr(json, "body", path) ?? "",
            authorAssociation: optionalStr(json, "author_association", path),
            url: optionalStr(json, "html_url", path),
          });
          break;
        case "closed":
        case "reopened":
          events.push({ event, at, actor, stateReason: optionalStr(json, "state_reason", path) });
          break;
        case "assigned":
        case "unassigned":
          events.push({ event, at, actor, assignee: loginOf(json.assignee, `${path}.assignee`) });
          break;
        case "labeled":
        case "unlabeled": {
          const label = json.label === undefined ? null : record(json.label, `${path}.label`);
          events.push({
            event,
            at,
            actor,
            label: label ? optionalStr(label, "name", `${path}.label`) : null,
          });
          break;
        }
        case "milestoned":
        case "demilestoned": {
          const milestone =
            json.milestone === undefined ? null : record(json.milestone, `${path}.milestone`);
          events.push({
            event,
            at,
            actor,
            milestone: milestone ? optionalStr(milestone, "title", `${path}.milestone`) : null,
          });
          break;
        }
        case "referenced":
        case "committed":
          events.push({ event, at, actor, sha: optionalStr(json, "commit_id", path) });
          break;
        default:
          events.push({
            event: "other",
            at,
            actor,
            name: event,
            detail: optionalStr(json, "state_reason", path),
          });
      }
    } catch {
      dropped++;
    }
  }
  return { events, dropped, received: items.length };
}

export type PullRequestPayload = {
  number: number;
  title: string;
  state: "open" | "closed";
  mergedAt: string | null;
  mergedAtKnown: boolean;
  closedAt: string | null;
  createdAt: string;
  htmlUrl: string;
  author: string | null;
  draft: boolean;
};

export function parsePullRequestPayload(value: unknown): PullRequestPayload {
  const json = record(value, "pull_request");
  const state = str(json, "state", "pull_request");
  if (state !== "open" && state !== "closed")
    throw new GuardError("pull_request.state must be open or closed");
  const merge = mergeField(json, "pull_request");
  return {
    number: int(json, "number", "pull_request"),
    title: str(json, "title", "pull_request"),
    state,
    mergedAt: merge.at,
    mergedAtKnown: merge.known,
    closedAt: optionalStr(json, "closed_at", "pull_request"),
    createdAt: str(json, "created_at", "pull_request"),
    htmlUrl: str(json, "html_url", "pull_request"),
    author: loginOf(json.user, "pull_request.user"),
    draft: bool(json, "draft", "pull_request", false),
  };
}

export type PullRequestFilePayload = {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
};

export function parsePullRequestFilesPayload(value: unknown): PullRequestFilePayload[] {
  return array(value, "pull_request.files").map((item, index) => {
    const json = record(item, `pull_request.files[${index}]`);
    return {
      filename: str(json, "filename", `pull_request.files[${index}]`),
      status: str(json, "status", `pull_request.files[${index}]`),
      additions: int(json, "additions", `pull_request.files[${index}]`),
      deletions: int(json, "deletions", `pull_request.files[${index}]`),
      changes: int(json, "changes", `pull_request.files[${index}]`),
    };
  });
}

export type CommunityProfilePayload = {
  contributing: string | null;
  pullRequestTemplate: string | null;
};

function fileUrl(value: unknown, path: string): string | null {
  if (value === null || value === undefined) return null;
  const file = record(value, path);
  return optionalStr(file, "html_url", path);
}

export function parseCommunityProfilePayload(value: unknown): CommunityProfilePayload {
  const json = record(value, "community_profile");
  const files = record(json.files ?? {}, "community_profile.files");
  return {
    contributing: fileUrl(files.contributing, "community_profile.files.contributing"),
    pullRequestTemplate: fileUrl(
      files.pull_request_template,
      "community_profile.files.pull_request_template",
    ),
  };
}

export function parseRawContent(
  body: string,
  maxChars = 64_000,
): { text: string; truncated: boolean } {
  if (typeof body !== "string") throw new GuardError("content body must be text");
  // eslint-disable-next-line no-control-regex -- binary control characters are exactly what is rejected
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(body))
    throw new GuardError("content contains binary control characters");
  return body.length > maxChars
    ? { text: body.slice(0, maxChars), truncated: true }
    : { text: body, truncated: false };
}

export type SearchItemPayload = {
  number: number;
  title: string;
  htmlUrl: string;
  isPullRequest: boolean;
  repositoryUrl: string;
  // Bounded source text for a quoted excerpt. Null when GitHub did not return it.
  body: string | null;
};

export type SearchPayload = { totalCount: number; incomplete: boolean; items: SearchItemPayload[] };

export function parseSearchPayload(value: unknown): SearchPayload {
  const json = record(value, "search");
  return {
    totalCount: int(json, "total_count", "search"),
    incomplete: bool(json, "incomplete_results", "search", false),
    items: array(json.items ?? [], "search.items").map((item, index) => {
      const entry = record(item, `search.items[${index}]`);
      const body = optionalStr(entry, "body", `search.items[${index}]`);
      return {
        number: int(entry, "number", `search.items[${index}]`),
        title: str(entry, "title", `search.items[${index}]`),
        htmlUrl: str(entry, "html_url", `search.items[${index}]`),
        isPullRequest: entry.pull_request !== undefined && entry.pull_request !== null,
        repositoryUrl: str(entry, "repository_url", `search.items[${index}]`),
        body: body === null ? null : body.slice(0, 20_000),
      };
    }),
  };
}

export function assertRepoRef(ref: RepoRef): void {
  if (!isValidSegment(ref.owner) || !isValidSegment(ref.repo)) {
    throw new GuardError("invalid repository reference");
  }
}
