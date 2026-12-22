import type { IssueRef, PullRequestRef, RepoRef } from "./types";

const SEGMENT = /^[A-Za-z0-9._-]{1,100}$/;

export function isValidSegment(value: string): boolean {
  return SEGMENT.test(value) && value !== "." && value !== "..";
}

export function repoKey(ref: RepoRef): string {
  return `${ref.owner.toLowerCase()}/${ref.repo.toLowerCase()}`;
}

export function issueKey(ref: IssueRef): string {
  return `${repoKey(ref)}#${ref.number}`;
}

export function pullRequestIdentity(ref: PullRequestRef): string {
  return `${repoKey(ref.repo)}#${ref.number}`;
}

export function sameRepo(a: RepoRef, b: RepoRef): boolean {
  return repoKey(a) === repoKey(b);
}

export function repoWebUrl(ref: RepoRef): string {
  return `https://github.com/${ref.owner}/${ref.repo}`;
}

export function issueWebUrl(ref: IssueRef): string {
  return `${repoWebUrl(ref)}/issues/${ref.number}`;
}

export function pullRequestWebUrl(ref: PullRequestRef): string {
  return `${repoWebUrl(ref.repo)}/pull/${ref.number}`;
}

export function parseRepositoryApiUrl(url: string): RepoRef | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.origin !== "https://api.github.com") return null;
  const match = /^\/repos\/([^/]+)\/([^/]+)\/?$/.exec(parsed.pathname);
  if (!match) return null;
  const owner = match[1];
  const repo = match[2];
  if (!owner || !repo || !isValidSegment(owner) || !isValidSegment(repo)) return null;
  return { owner, repo };
}
