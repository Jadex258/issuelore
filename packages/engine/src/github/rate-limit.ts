import type { RateLimitSnapshot, RequestCounts } from "../domain/types";

export type RequestPurpose =
  | "repo"
  | "issue"
  | "timeline"
  | "pull_request"
  | "pull_request_files"
  | "community"
  | "content"
  | "search";

export type RequestRecord = {
  purpose: RequestPurpose;
  path: string;
  status: number;
  resource: string;
  startedAt: string;
  durationMs: number;
  attempt: number;
  conditional: boolean;
};

export function getHeader(headers: Record<string, string>, name: string): string | null {
  const lower = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === lower) return value;
  }
  return null;
}

function intOrNull(value: string | null): number | null {
  if (value === null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function readRateLimit(
  headers: Record<string, string>,
  observedAt: string,
): RateLimitSnapshot | null {
  const limit = intOrNull(getHeader(headers, "x-ratelimit-limit"));
  const remaining = intOrNull(getHeader(headers, "x-ratelimit-remaining"));
  const used = intOrNull(getHeader(headers, "x-ratelimit-used"));
  const resetSeconds = intOrNull(getHeader(headers, "x-ratelimit-reset"));
  const resource = getHeader(headers, "x-ratelimit-resource") ?? "unknown";
  if (limit === null && remaining === null && used === null && resetSeconds === null) return null;
  return {
    resource,
    limit,
    remaining,
    used,
    resetAt: resetSeconds === null ? null : new Date(resetSeconds * 1000).toISOString(),
    observedAt,
  };
}

export function readRetryAfter(headers: Record<string, string>): number | null {
  return intOrNull(getHeader(headers, "retry-after"));
}

export type BudgetMark = {
  records: number;
  retries: number;
  redirects: number;
  conditional: number;
  cacheHits: number;
};

export class BudgetLedger {
  private readonly records: RequestRecord[] = [];
  private readonly latest = new Map<string, RateLimitSnapshot>();
  private retries = 0;
  private redirects = 0;
  private conditional = 0;
  private cacheHits = 0;

  note(record: RequestRecord): void {
    this.records.push(record);
    if (record.conditional) this.conditional++;
  }

  noteRetry(): void {
    this.retries++;
  }

  noteRedirect(): void {
    this.redirects++;
  }

  noteCacheHit(): void {
    this.cacheHits++;
  }

  noteRateLimit(snapshot: RateLimitSnapshot): void {
    this.latest.set(snapshot.resource, snapshot);
  }

  latestRateLimit(resource: string): RateLimitSnapshot | null {
    return this.latest.get(resource) ?? null;
  }

  latestAll(): RateLimitSnapshot[] {
    return [...this.latest.values()].sort((a, b) => a.resource.localeCompare(b.resource));
  }

  canRequest(resource: "core" | "search"): boolean {
    const snapshot = this.latest.get(resource);
    if (!snapshot || snapshot.remaining === null) return true;
    return snapshot.remaining > 0;
  }

  requestRecords(): readonly RequestRecord[] {
    return this.records;
  }

  mark(): BudgetMark {
    return {
      records: this.records.length,
      retries: this.retries,
      redirects: this.redirects,
      conditional: this.conditional,
      cacheHits: this.cacheHits,
    };
  }

  summarySince(mark: BudgetMark): RequestCounts {
    const records = this.records.slice(mark.records);
    const byPurpose: Record<string, number> = {};
    let core = 0;
    let search = 0;
    for (const record of records) {
      byPurpose[record.purpose] = (byPurpose[record.purpose] ?? 0) + 1;
      if (record.resource === "search") search++;
      else core++;
    }
    const successful = records.filter((record) => record.status === 200).length;
    const notModified = records.filter((record) => record.status === 304).length;
    const failed = records.filter((record) => record.status === 0 || record.status >= 400).length;
    const lastResponseAt =
      records
        .filter((record) => record.status > 0)
        .map((record) => new Date(Date.parse(record.startedAt) + record.durationMs).toISOString())
        .sort()
        .at(-1) ?? null;
    return {
      total: records.length,
      core,
      search,
      byPurpose,
      retries: this.retries - mark.retries,
      redirects: this.redirects - mark.redirects,
      conditional: this.conditional - mark.conditional,
      cacheHits: this.cacheHits - mark.cacheHits,
      successful,
      notModified,
      failed,
      lastResponseAt,
    };
  }

  summary(): RequestCounts {
    return this.summarySince({
      records: 0,
      retries: 0,
      redirects: 0,
      conditional: 0,
      cacheHits: 0,
    });
  }
}
