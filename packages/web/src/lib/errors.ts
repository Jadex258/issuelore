import { GithubError, InputError } from "@issuelore/engine";

export type ViewErrorKind =
  | "invalid"
  | "not_an_issue"
  | "not_found"
  | "rate_limited"
  | "redirect"
  | "timeout"
  | "offline"
  | "malformed"
  | "forbidden"
  | "unknown";

export type ViewError = {
  kind: ViewErrorKind;
  title: string;
  message: string;
  hint: string | null;
  retryable: boolean;
};

export function toViewError(error: unknown): ViewError {
  if (error instanceof InputError) {
    return {
      kind: error.code === "not_an_issue" ? "not_an_issue" : "invalid",
      title: "That input cannot be investigated",
      message: error.message,
      hint: error.hint,
      retryable: false,
    };
  }
  if (error instanceof GithubError) {
    switch (error.code) {
      case "not_found":
        return {
          kind: "not_found",
          title: "Repository not found",
          message: "GitHub returned 404. The repository may be private, deleted or renamed.",
          hint: "Check the URL, or open it on GitHub.",
          retryable: false,
        };
      case "issue_not_found":
        return {
          kind: "not_found",
          title: "Issue not found",
          message:
            "The repository exists, but this issue number does not. It may be deleted or transferred.",
          hint: "Check the issue number, or search the repository on GitHub.",
          retryable: false,
        };
      case "rate_limited":
        return {
          kind: "rate_limited",
          title: "The anonymous API limit is reached",
          message: error.resetAt
            ? `GitHub allows 60 anonymous requests per hour per IP. The limit resets at ${new Date(error.resetAt).toLocaleTimeString()}.`
            : "GitHub allows 60 anonymous requests per hour per IP. Wait for the limit to reset.",
          hint: "Completed sections stay visible. No token is requested or accepted.",
          retryable: true,
        };
      case "redirect_rejected":
        return {
          kind: "redirect",
          title: "GitHub redirected this request",
          message:
            "The destination cannot be validated in the browser, so it was not followed. The repository or issue may have moved.",
          hint: "Open it on GitHub to confirm the current location, then paste the new URL.",
          retryable: false,
        };
      case "timeout":
        return {
          kind: "timeout",
          title: "GitHub did not answer in time",
          message: "The request timed out after the configured deadline and the bounded retries.",
          hint: "Retry, or check your connection.",
          retryable: true,
        };
      case "network_error":
        return {
          kind: "offline",
          title: "Could not reach GitHub",
          message: navigator.onLine
            ? "The request failed before a response arrived."
            : "You appear to be offline.",
          hint: "Check your connection and retry.",
          retryable: true,
        };
      case "malformed_response":
      case "upstream_error":
        return {
          kind: "malformed",
          title: "GitHub returned an unexpected response",
          message: error.message,
          hint: "Retry. If it persists, the API shape may have changed.",
          retryable: true,
        };
      case "forbidden":
        return {
          kind: "forbidden",
          title: "GitHub refused the request",
          message: "The resource may be restricted or the request may be malformed.",
          hint: "Open the issue on GitHub to check access.",
          retryable: false,
        };
      case "unavailable_legal":
        return {
          kind: "forbidden",
          title: "Unavailable for legal reasons",
          message: "GitHub reports this resource as unavailable (HTTP 451).",
          hint: null,
          retryable: false,
        };
      case "resource_unavailable":
        return {
          kind: "unknown",
          title: "The resource is gone",
          message: "GitHub reports that this resource no longer exists.",
          hint: "Open the issue on GitHub.",
          retryable: false,
        };
      case "aborted":
        return {
          kind: "unknown",
          title: "Cancelled",
          message: "The investigation was cancelled.",
          hint: null,
          retryable: false,
        };
    }
  }
  return {
    kind: "unknown",
    title: "Something went wrong",
    message: error instanceof Error ? error.message : String(error),
    hint: "Retry, or open the issue on GitHub.",
    retryable: true,
  };
}
