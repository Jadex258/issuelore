import type { IssueRef, RateLimitSnapshot, RepoRef } from "../domain/types";
import type { GithubError } from "../errors";
import type {
  CommunityProfilePayload,
  IssuePayload,
  PullRequestFilePayload,
  PullRequestPayload,
  RepositoryPayload,
  SearchPayload,
  TimelineEvent,
} from "./guards";

export type Paged<T> = {
  items: T[];
  page: number;
  perPage: number;
  dropped: number;
  rawCount: number;
};

export type Result<T> =
  | { ok: true; value: T; cached: boolean; rateLimit: RateLimitSnapshot | null }
  | { ok: false; error: GithubError; rateLimit: RateLimitSnapshot | null };

export type RawContent = { text: string; truncated: boolean };

export interface GithubClient {
  getRepository(ref: RepoRef, signal?: AbortSignal): Promise<Result<RepositoryPayload>>;
  getIssue(ref: IssueRef, signal?: AbortSignal): Promise<Result<IssuePayload>>;
  listTimeline(
    ref: IssueRef,
    page: number,
    signal?: AbortSignal,
  ): Promise<Result<Paged<TimelineEvent>>>;
  getPullRequest(
    ref: RepoRef,
    number: number,
    signal?: AbortSignal,
  ): Promise<Result<PullRequestPayload>>;
  listPullRequestFiles(
    ref: RepoRef,
    number: number,
    page: number,
    signal?: AbortSignal,
  ): Promise<Result<Paged<PullRequestFilePayload>>>;
  getCommunityProfile(ref: RepoRef, signal?: AbortSignal): Promise<Result<CommunityProfilePayload>>;
  getContent(
    ref: RepoRef,
    path: string,
    refName: string,
    signal?: AbortSignal,
  ): Promise<Result<RawContent>>;
  searchIssues(
    query: string,
    perPage: number,
    page: number,
    signal?: AbortSignal,
  ): Promise<Result<SearchPayload>>;
}
