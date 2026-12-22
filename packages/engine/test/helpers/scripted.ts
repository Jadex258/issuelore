import type { HttpRequest, HttpResponse, HttpTransport } from "../../src/http/transport";

export type Handler = (request: HttpRequest, call: number) => HttpResponse | Promise<HttpResponse>;

export class ScriptedTransport implements HttpTransport {
  readonly calls: HttpRequest[] = [];
  private readonly handlers: Handler[];

  constructor(handlers: Handler[]) {
    this.handlers = handlers;
  }

  async send(request: HttpRequest, signal?: AbortSignal): Promise<HttpResponse> {
    if (signal?.aborted) throw new Error("Aborted");
    this.calls.push(request);
    const handler = this.handlers[Math.min(this.calls.length - 1, this.handlers.length - 1)];
    if (!handler) throw new Error("No handler");
    return handler(request, this.calls.length - 1);
  }
}

export function json(
  request: HttpRequest,
  body: unknown,
  options: { status?: number; headers?: Record<string, string> } = {},
): HttpResponse {
  const isSearch = new URL(request.url).pathname.startsWith("/search/");
  return {
    status: options.status ?? 200,
    headers: {
      "content-type": "application/json",
      "x-ratelimit-limit": isSearch ? "10" : "60",
      "x-ratelimit-resource": isSearch ? "search" : "core",
      ...options.headers,
    },
    body: JSON.stringify(body),
    url: request.url,
  };
}

export function raw(
  request: HttpRequest,
  body: string,
  options: { status?: number; headers?: Record<string, string> } = {},
): HttpResponse {
  return {
    status: options.status ?? 200,
    headers: { "content-type": "text/plain; charset=utf-8", ...options.headers },
    body,
    url: request.url,
  };
}

export const repoPayload = {
  full_name: "o/r",
  html_url: "https://github.com/o/r",
  description: "test repository",
  stargazers_count: 10,
  forks_count: 2,
  open_issues_count: 5,
  default_branch: "main",
  archived: false,
  has_issues: true,
  pushed_at: "2026-12-01T00:00:00Z",
  license: null,
  owner: { type: "User" },
};

export function issuePayload(number = 1, overrides: Record<string, unknown> = {}) {
  return {
    number,
    title: `Issue ${number}`,
    state: "open",
    state_reason: null,
    labels: [],
    user: { login: "reporter" },
    author_association: "NONE",
    created_at: "2025-01-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    closed_at: null,
    comments: 0,
    html_url: `https://github.com/o/r/issues/${number}`,
    locked: false,
    ...overrides,
  };
}

export function crossReference(
  number: number,
  options: {
    repo?: { owner: string; repo: string };
    state?: string;
    mergedAt?: string | null;
    title?: string;
    at?: string;
  } = {},
) {
  const owner = options.repo?.owner ?? "o";
  const repo = options.repo?.repo ?? "r";
  const state = options.state ?? "open";
  const mergedAt = options.mergedAt ?? null;
  return {
    event: "cross-referenced",
    created_at: options.at ?? "2026-01-01T00:00:00Z",
    actor: { login: "actor" },
    source: {
      type: "issue",
      issue: {
        repository_url: `https://api.github.com/repos/${owner}/${repo}`,
        number,
        title: options.title ?? `PR ${number}`,
        state,
        html_url: `https://github.com/${owner}/${repo}/pull/${number}`,
        pull_request: {
          merged_at: mergedAt,
          html_url: `https://github.com/${owner}/${repo}/pull/${number}`,
        },
        draft: false,
        closed_at: state === "closed" ? "2026-02-01T00:00:00Z" : null,
        created_at: "2025-12-01T00:00:00Z",
        user: { login: "contributor" },
      },
    },
  };
}

export function comment(at = "2026-01-01T00:00:00Z", association = "MEMBER") {
  return {
    event: "commented",
    created_at: at,
    actor: { login: "maintainer" },
    body: "Thanks, please keep the change small.",
    author_association: association,
    html_url: "https://github.com/o/r/issues/1#issuecomment-1",
  };
}

export function pullRequest(
  number: number,
  options: { merged?: boolean; draft?: boolean; title?: string } = {},
) {
  return {
    number,
    title: options.title ?? `PR ${number}`,
    state: options.merged ? "closed" : "open",
    merged_at: options.merged ? "2026-12-02T00:00:00Z" : null,
    closed_at: options.merged ? "2026-12-02T00:00:00Z" : null,
    created_at: "2026-01-01T00:00:00Z",
    html_url: `https://github.com/o/r/pull/${number}`,
    user: { login: "contributor" },
    draft: options.draft ?? false,
  };
}

export function fileList(filenames: string[]) {
  return filenames.map((filename) => ({
    filename,
    status: "modified",
    additions: 1,
    deletions: 0,
    changes: 1,
  }));
}
