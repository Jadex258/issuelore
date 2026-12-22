import type { IssueRef, RateLimitSnapshot, RepoRef } from "../domain/types";
import { AbortError, GithubError, isAbortError } from "../errors";
import type { HttpTransport, Sleep } from "../http/transport";
import type { GithubClient, Paged, RawContent, Result } from "./client";
import { MemoryResponseCache } from "./cache";
import { endpoints, assertAllowedApiUrl } from "./endpoints";
import { mapHttpError } from "./error-mapping";
import {
  GuardError,
  parseCommunityProfilePayload,
  parseIssuePayload,
  parsePullRequestFilesPayload,
  parsePullRequestPayload,
  parseRawContent,
  parseRepositoryPayload,
  parseSearchPayload,
  parseTimelinePayload,
} from "./guards";
import type {
  CommunityProfilePayload,
  IssuePayload,
  PullRequestFilePayload,
  PullRequestPayload,
  RepositoryPayload,
  SearchPayload,
  TimelineEvent,
} from "./guards";
import { BudgetLedger, getHeader, readRateLimit } from "./rate-limit";

export type Clock = { now(): Date };

export type RestClientOptions = {
  transport: HttpTransport;
  cache: MemoryResponseCache;
  ledger: BudgetLedger;
  clock: Clock;
  sleep: Sleep;
  maxRetries?: number;
  baseDelayMs?: number;
  ttlMs?: number;
  apiVersion?: string;
};

type RequestSpec<T> = {
  purpose:
    | "repo"
    | "issue"
    | "timeline"
    | "pull_request"
    | "pull_request_files"
    | "community"
    | "content"
    | "search";
  url: string;
  parseJson?: (value: unknown) => T;
  parseRaw?: (body: string) => T;
  accept?: string | undefined;
  signal?: AbortSignal | undefined;
};

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 307 || status === 308;
}

function safeJson(body: string): unknown {
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new GuardError("response is not valid JSON");
  }
}

function safeMessage(body: string): string {
  try {
    const parsed = JSON.parse(body) as { message?: unknown };
    if (typeof parsed.message === "string") return parsed.message.slice(0, 200);
  } catch {
    // Not JSON. Fall through to a bounded plain-text message.
  }
  // eslint-disable-next-line no-control-regex -- strip control characters from untrusted error text
  return body.replace(/[\u0000-\u001f]+/g, " ").slice(0, 200);
}

function asGithubError(error: unknown): GithubError {
  if (error instanceof GithubError) return error;
  return new GithubError("malformed_response", "Unexpected engine error", { cause: error });
}

async function sleepWithAbort(
  sleep: Sleep,
  milliseconds: number,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) throw new AbortError();
  await sleep(milliseconds, signal);
  if (signal?.aborted) throw new AbortError();
}

export class RestGithubClient implements GithubClient {
  private readonly transport: HttpTransport;
  private readonly cache: MemoryResponseCache;
  private readonly ledger: BudgetLedger;
  private readonly clock: Clock;
  private readonly sleep: Sleep;
  private readonly maxRetries: number;
  private readonly baseDelayMs: number;
  private readonly ttlMs: number;
  private readonly apiVersion: string;

  constructor(options: RestClientOptions) {
    this.transport = options.transport;
    this.cache = options.cache;
    this.ledger = options.ledger;
    this.clock = options.clock;
    this.sleep = options.sleep;
    this.maxRetries = options.maxRetries ?? 2;
    this.baseDelayMs = options.baseDelayMs ?? 500;
    this.ttlMs = options.ttlMs ?? 5 * 60_000;
    this.apiVersion = options.apiVersion ?? "2026-03-10";
  }

  getRepository(ref: RepoRef, signal?: AbortSignal): Promise<Result<RepositoryPayload>> {
    return this.request({
      purpose: "repo",
      url: endpoints.repository(ref),
      parseJson: parseRepositoryPayload,
      signal,
    });
  }

  getIssue(ref: IssueRef, signal?: AbortSignal): Promise<Result<IssuePayload>> {
    return this.request({
      purpose: "issue",
      url: endpoints.issue(ref),
      parseJson: parseIssuePayload,
      signal,
    });
  }

  async listTimeline(
    ref: IssueRef,
    page: number,
    signal?: AbortSignal,
  ): Promise<Result<Paged<TimelineEvent>>> {
    return this.request({
      purpose: "timeline",
      url: endpoints.timeline(ref, page),
      signal,
      parseJson: (value) => {
        const parsed = parseTimelinePayload(value);
        return {
          items: parsed.events,
          page,
          perPage: 100,
          dropped: parsed.dropped,
          rawCount: parsed.received,
        };
      },
    });
  }

  getPullRequest(
    ref: RepoRef,
    number: number,
    signal?: AbortSignal,
  ): Promise<Result<PullRequestPayload>> {
    return this.request({
      purpose: "pull_request",
      url: endpoints.pullRequest(ref, number),
      parseJson: parsePullRequestPayload,
      signal,
    });
  }

  async listPullRequestFiles(
    ref: RepoRef,
    number: number,
    page: number,
    signal?: AbortSignal,
  ): Promise<Result<Paged<PullRequestFilePayload>>> {
    return this.request({
      purpose: "pull_request_files",
      url: endpoints.pullRequestFiles(ref, number, page),
      signal,
      parseJson: (value) => {
        const items = parsePullRequestFilesPayload(value);
        return { items, page, perPage: 100, dropped: 0, rawCount: items.length };
      },
    });
  }

  getCommunityProfile(
    ref: RepoRef,
    signal?: AbortSignal,
  ): Promise<Result<CommunityProfilePayload>> {
    return this.request({
      purpose: "community",
      url: endpoints.communityProfile(ref),
      parseJson: parseCommunityProfilePayload,
      signal,
    });
  }

  getContent(
    ref: RepoRef,
    path: string,
    refName: string,
    signal?: AbortSignal,
  ): Promise<Result<RawContent>> {
    return this.request({
      purpose: "content",
      url: endpoints.content(ref, path, refName),
      accept: "application/vnd.github.raw",
      parseRaw: (body) => parseRawContent(body),
      signal,
    });
  }

  searchIssues(
    query: string,
    perPage: number,
    page: number,
    signal?: AbortSignal,
  ): Promise<Result<SearchPayload>> {
    return this.request({
      purpose: "search",
      url: endpoints.searchIssues(query, perPage, page),
      parseJson: parseSearchPayload,
      signal,
    });
  }

  private async request<T>(spec: RequestSpec<T>): Promise<Result<T>> {
    const resource: "core" | "search" = spec.url.includes("/search/") ? "search" : "core";
    let url = spec.url;
    let redirects = 0;
    let retries = 0;
    let bypassBudget = false;

    for (;;) {
      if (spec.signal?.aborted) throw new AbortError();

      const now = this.clock.now().getTime();
      const fresh = this.cache.getFresh(url, now);
      if (fresh) {
        this.ledger.noteCacheHit();
        return {
          ok: true,
          value: fresh.value as T,
          cached: true,
          rateLimit: this.ledger.latestRateLimit(resource),
        };
      }

      if (!bypassBudget && !this.ledger.canRequest(resource)) {
        const snapshot = this.ledger.latestRateLimit(resource);
        return {
          ok: false,
          error: new GithubError("rate_limited", "The GitHub API rate limit was reached.", {
            resetAt: snapshot?.resetAt ?? null,
          }),
          rateLimit: snapshot,
        };
      }
      bypassBudget = false;

      const revalidation = this.cache.getForRevalidation(url);
      const headers: Record<string, string> = {
        Accept: spec.accept ?? "application/vnd.github+json",
        "X-GitHub-Api-Version": this.apiVersion,
      };
      const conditional = Boolean(revalidation?.etag);
      if (revalidation?.etag) headers["If-None-Match"] = revalidation.etag;

      const started = this.clock.now();
      let response;
      try {
        response = await this.transport.send({ url, method: "GET", headers }, spec.signal);
      } catch (error) {
        if (spec.signal?.aborted || isAbortError(error)) throw new AbortError();
        const finished = this.clock.now();
        this.ledger.note({
          purpose: spec.purpose,
          path: new URL(url).pathname,
          status: 0,
          resource,
          startedAt: started.toISOString(),
          durationMs: finished.getTime() - started.getTime(),
          attempt: retries,
          conditional,
        });
        if (error instanceof Error && error.name === "RedirectError") {
          return {
            ok: false,
            error: new GithubError("redirect_rejected", error.message),
            rateLimit: this.ledger.latestRateLimit(resource),
          };
        }
        const timedOut = error instanceof Error && error.name === "TimeoutError";
        if (retries < this.maxRetries) {
          await sleepWithAbort(this.sleep, this.baseDelayMs * 2 ** retries, spec.signal);
          retries++;
          this.ledger.noteRetry();
          continue;
        }
        return {
          ok: false,
          error: timedOut
            ? new GithubError("timeout", "The GitHub request timed out.", { cause: error })
            : new GithubError("network_error", "The request could not reach GitHub.", {
                cause: error,
              }),
          rateLimit: this.ledger.latestRateLimit(resource),
        };
      }

      if (spec.signal?.aborted) throw new AbortError();

      let finalUrl: URL;
      try {
        finalUrl = assertAllowedApiUrl(response.url || url);
      } catch (error) {
        return {
          ok: false,
          error: asGithubError(error),
          rateLimit: this.ledger.latestRateLimit(resource),
        };
      }
      if (finalUrl.toString() !== url) {
        redirects++;
        this.ledger.noteRedirect();
      }

      const observedAt = this.clock.now().toISOString();
      const rateLimit = readRateLimit(response.headers, observedAt);
      if (rateLimit) this.ledger.noteRateLimit(rateLimit);

      const finished = this.clock.now();
      this.ledger.note({
        purpose: spec.purpose,
        path: finalUrl.pathname,
        status: response.status,
        resource,
        startedAt: started.toISOString(),
        durationMs: finished.getTime() - started.getTime(),
        attempt: retries,
        conditional,
      });

      if (response.status === 304) {
        if (!revalidation) {
          return {
            ok: false,
            error: new GithubError("upstream_error", "GitHub returned 304 without a cached copy.", {
              status: 304,
            }),
            rateLimit,
          };
        }
        this.cache.touch(url, this.clock.now().getTime() + this.ttlMs);
        return { ok: true, value: revalidation.value as T, cached: true, rateLimit };
      }

      if (response.status === 200) {
        try {
          const value = spec.parseRaw
            ? spec.parseRaw(response.body)
            : spec.parseJson
              ? spec.parseJson(safeJson(response.body))
              : undefined;
          if (value === undefined) throw new GuardError("request has no parser");
          this.cache.set(url, {
            etag: getHeader(response.headers, "etag"),
            value,
            storedAt: this.clock.now().getTime(),
            expiresAt: this.clock.now().getTime() + this.ttlMs,
          });
          return { ok: true, value, cached: false, rateLimit };
        } catch (error) {
          return {
            ok: false,
            error: new GithubError(
              "malformed_response",
              "GitHub returned an unexpected response shape.",
              {
                status: 200,
                cause: error,
              },
            ),
            rateLimit,
          };
        }
      }

      if (isRedirect(response.status)) {
        const location = getHeader(response.headers, "location");
        if (!location) {
          return {
            ok: false,
            error: new GithubError("malformed_response", "Redirect without a location.", {
              status: response.status,
            }),
            rateLimit,
          };
        }
        if (redirects > 3) {
          return {
            ok: false,
            error: new GithubError("redirect_rejected", "Too many redirects.", {
              status: response.status,
            }),
            rateLimit,
          };
        }
        const target = new URL(location, url).toString();
        try {
          assertAllowedApiUrl(target);
        } catch (error) {
          return { ok: false, error: asGithubError(error), rateLimit };
        }
        redirects++;
        this.ledger.noteRedirect();
        url = target;
        continue;
      }

      const error = mapHttpError(
        response.status,
        response.headers,
        safeMessage(response.body),
        spec.purpose === "issue" ? "issue" : spec.purpose === "repo" ? "repo" : "resource",
      );

      if (
        error.code === "rate_limited" &&
        error.retryAfterSeconds !== null &&
        error.retryAfterSeconds <= 60 &&
        retries < 1
      ) {
        await sleepWithAbort(this.sleep, error.retryAfterSeconds * 1000, spec.signal);
        retries++;
        this.ledger.noteRetry();
        bypassBudget = true;
        continue;
      }

      if (
        (error.code === "upstream_error" || error.code === "network_error") &&
        retries < this.maxRetries
      ) {
        await sleepWithAbort(this.sleep, this.baseDelayMs * 2 ** retries, spec.signal);
        retries++;
        this.ledger.noteRetry();
        continue;
      }

      return { ok: false, error, rateLimit };
    }
  }
}

export type { RateLimitSnapshot };
