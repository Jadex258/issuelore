import type { IssueRef, RepoRef } from "../domain/types";
import { GithubError } from "../errors";

export const API_ORIGIN = "https://api.github.com";
export const API_VERSION = "2026-03-10";

const REPOSITORY_PATH = /^\/repos\/[^/]+\/[^/]+/;
const ALLOWED_EXACT = new Set(["/rate_limit"]);
const ALLOWED_PREFIXES = ["/search/issues"] as const;

function encodeSegment(value: string): string {
  return encodeURIComponent(value);
}

function encodeRepo(ref: RepoRef): string {
  return `/repos/${encodeSegment(ref.owner)}/${encodeSegment(ref.repo)}`;
}

export function assertAllowedApiUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new GithubError("redirect_rejected", "Rejected a malformed API URL.");
  }
  if (url.origin !== API_ORIGIN) {
    throw new GithubError("redirect_rejected", "Rejected a request to a non-GitHub API origin.");
  }
  const allowed =
    REPOSITORY_PATH.test(url.pathname) ||
    ALLOWED_EXACT.has(url.pathname) ||
    ALLOWED_PREFIXES.some((prefix) => url.pathname.startsWith(prefix));
  if (!allowed) {
    throw new GithubError(
      "redirect_rejected",
      "Rejected an API path outside the documented allowlist.",
    );
  }
  if (url.username || url.password) {
    throw new GithubError("redirect_rejected", "Rejected API URL with credentials.");
  }
  return url;
}

export function apiUrl(path: string): string {
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new GithubError(
      "redirect_rejected",
      "API paths must be absolute and start with a single slash.",
    );
  }
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
  if (/[\\\u0000-\u001f]/.test(path)) {
    throw new GithubError("redirect_rejected", "Rejected an API path with control characters.");
  }
  const url = new URL(path, API_ORIGIN);
  return assertAllowedApiUrl(url.toString()).toString();
}

export function encodeContentPath(path: string): string {
  const segments = path.split("/").filter((segment) => segment.length > 0);
  if (segments.length === 0 || segments.some((segment) => segment === "." || segment === "..")) {
    throw new GithubError("redirect_rejected", "Rejected an unsafe content path.");
  }
  return segments.map(encodeSegment).join("/");
}

export const endpoints = {
  repository(ref: RepoRef): string {
    return apiUrl(encodeRepo(ref));
  },
  issue(ref: IssueRef): string {
    return apiUrl(`${encodeRepo(ref)}/issues/${ref.number}`);
  },
  timeline(ref: IssueRef, page: number): string {
    return apiUrl(`${encodeRepo(ref)}/issues/${ref.number}/timeline?per_page=100&page=${page}`);
  },
  pullRequest(ref: RepoRef, number: number): string {
    return apiUrl(`${encodeRepo(ref)}/pulls/${number}`);
  },
  pullRequestFiles(ref: RepoRef, number: number, page: number): string {
    return apiUrl(`${encodeRepo(ref)}/pulls/${number}/files?per_page=100&page=${page}`);
  },
  communityProfile(ref: RepoRef): string {
    return apiUrl(`${encodeRepo(ref)}/community/profile`);
  },
  content(ref: RepoRef, path: string, refName?: string): string {
    const base = `${encodeRepo(ref)}/contents/${encodeContentPath(path)}`;
    return apiUrl(refName ? `${base}?ref=${encodeSegment(refName)}` : base);
  },
  searchIssues(query: string, perPage: number, page = 1): string {
    const params = new URLSearchParams({ q: query, per_page: String(perPage), page: String(page) });
    return apiUrl(`/search/issues?${params.toString()}`);
  },
  rateLimit(): string {
    return apiUrl("/rate_limit");
  },
};
