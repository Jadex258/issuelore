import { GithubError } from "../errors";
import { readRetryAfter } from "./rate-limit";

function header(headers: Record<string, string>, name: string): string | null {
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) return value;
  }
  return null;
}

function resetAt(headers: Record<string, string>): string | null {
  const raw = header(headers, "x-ratelimit-reset");
  if (!raw) return null;
  const seconds = Number(raw);
  return Number.isFinite(seconds) ? new Date(seconds * 1000).toISOString() : null;
}

export type ErrorContext = "repo" | "issue" | "resource";

export function mapHttpError(
  status: number,
  headers: Record<string, string>,
  message: string,
  context: ErrorContext,
): GithubError {
  const remaining = header(headers, "x-ratelimit-remaining");
  const retryAfter = readRetryAfter(headers);
  const isRateLimit =
    status === 429 || (status === 403 && (remaining === "0" || /rate limit/i.test(message)));

  if (isRateLimit) {
    return new GithubError("rate_limited", "The GitHub API rate limit was reached.", {
      status,
      retryAfterSeconds: retryAfter,
      resetAt: resetAt(headers),
    });
  }

  switch (status) {
    case 404:
      return context === "issue"
        ? new GithubError("issue_not_found", "Issue not found", { status })
        : new GithubError("not_found", "Resource not found", { status });
    case 410:
      return new GithubError("resource_unavailable", "Resource is gone", { status });
    case 451:
      return new GithubError("unavailable_legal", "Resource unavailable for legal reasons", {
        status,
      });
    case 403:
      return new GithubError("forbidden", "GitHub refused the request", { status });
    case 422:
      return new GithubError("malformed_response", "GitHub rejected the request parameters", {
        status,
      });
    default:
      return status >= 500
        ? new GithubError("upstream_error", "GitHub returned a server error", { status })
        : new GithubError("malformed_response", "Unexpected GitHub response", { status });
  }
}

export function isRetryable(error: GithubError): boolean {
  return error.code === "upstream_error" || error.code === "network_error";
}
