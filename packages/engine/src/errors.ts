export type InputErrorCode = "invalid_url" | "not_an_issue";

export class InputError extends Error {
  readonly code: InputErrorCode;
  readonly hint: string | null;

  constructor(code: InputErrorCode, message: string, hint: string | null = null) {
    super(message);
    this.name = "InputError";
    this.code = code;
    this.hint = hint;
  }
}

export type GithubErrorCode =
  | "not_found"
  | "issue_not_found"
  | "resource_unavailable"
  | "rate_limited"
  | "forbidden"
  | "unavailable_legal"
  | "upstream_error"
  | "network_error"
  | "timeout"
  | "malformed_response"
  | "redirect_rejected"
  | "aborted";

export class GithubError extends Error {
  readonly code: GithubErrorCode;
  readonly status: number | null;
  readonly retryAfterSeconds: number | null;
  readonly resetAt: string | null;
  readonly documentationUrl: string | null;

  constructor(
    code: GithubErrorCode,
    message: string,
    options: {
      status?: number | null;
      retryAfterSeconds?: number | null;
      resetAt?: string | null;
      documentationUrl?: string | null;
      cause?: unknown;
    } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "GithubError";
    this.code = code;
    this.status = options.status ?? null;
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
    this.resetAt = options.resetAt ?? null;
    this.documentationUrl = options.documentationUrl ?? null;
  }
}

export class AbortError extends Error {
  readonly code = "aborted" as const;

  constructor(message = "The investigation was cancelled") {
    super(message);
    this.name = "AbortError";
  }
}

export function isAbortError(error: unknown): boolean {
  return error instanceof AbortError || (error instanceof Error && error.name === "AbortError");
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}
