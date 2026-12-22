import type { LifecycleState } from "../domain/types";
import type { RepoRef } from "../domain/types";
import { pullRequestIdentity } from "../domain/identity";

export function relatedIdentity(repo: RepoRef, number: number): string {
  return pullRequestIdentity({ repo, number });
}

export function lifecyclePriority(state: LifecycleState): number {
  switch (state) {
    case "merged":
      return 0;
    case "open":
      return 1;
    case "draft":
      return 2;
    case "closed_unmerged":
      return 3;
    case "unknown":
      return 4;
  }
}

export type DedupeResult<T extends { identity: string }> = { items: T[]; duplicates: number };

export function dedupeByIdentity<T extends { identity: string; evidence?: unknown[] }>(
  items: readonly T[],
): DedupeResult<T> {
  const order: string[] = [];
  const byId = new Map<string, T>();
  let duplicates = 0;
  for (const item of items) {
    const existing = byId.get(item.identity);
    if (existing) {
      duplicates++;
      byId.set(item.identity, {
        ...existing,
        evidence: [...(existing.evidence ?? []), ...(item.evidence ?? [])],
      });
    } else {
      order.push(item.identity);
      byId.set(item.identity, item);
    }
  }
  return { items: order.map((id) => byId.get(id)!).filter(Boolean), duplicates };
}
