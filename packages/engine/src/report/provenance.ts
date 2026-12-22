import type { DataOrigin, RequestCounts } from "../domain/types";

/**
 * Describes where a report's data came from. A run with no network attempts but
 * cache hits is fully cached; one with both is mixed. A run with no attempts and
 * no cache hits has no evidence either way.
 */
export function deriveDataOrigin(requests: RequestCounts): DataOrigin {
  if (requests.total === 0) return requests.cacheHits > 0 ? "cache" : "unknown";
  if (requests.cacheHits > 0) return "mixed";
  return "network";
}
