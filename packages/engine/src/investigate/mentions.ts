import type { RepoRef } from "../domain/types";

export const MAX_MENTIONED_ISSUES = 5;

function stripNonProse(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    .replace(/`[^`\n]*`/g, " ");
}

function sameRepo(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

/**
 * Extracts same-repository issue numbers that a pull request body clearly
 * mentions. Cross-repository references, code samples, the pull request itself,
 * zero and oversized numbers are ignored. The result is deduplicated, ordered by
 * first appearance and bounded.
 */
export function extractSameRepoMentions(
  body: string | null | undefined,
  ref: RepoRef,
  selfNumber: number,
): number[] {
  if (!body) return [];
  const text = stripNonProse(body);
  const found: number[] = [];
  const add = (value: number) => {
    if (value <= 0 || value === selfNumber || !Number.isSafeInteger(value)) return;
    if (found.includes(value) || found.length >= MAX_MENTIONED_ISSUES) return;
    found.push(value);
  };

  const candidates: { index: number; number: number }[] = [];
  const escapedOwner = ref.owner.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedRepo = ref.repo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const fullUrl = new RegExp(
    `https?://(?:www\\.)?github\\.com/${escapedOwner}/${escapedRepo}/issues/(\\d+)`,
    "gi",
  );
  for (const match of text.matchAll(fullUrl)) {
    candidates.push({ index: match.index ?? 0, number: Number(match[1]) });
  }

  const hash = /#(\d+)(?!\d)/g;
  for (const match of text.matchAll(hash)) {
    const index = match.index ?? 0;
    const before = text.slice(0, index);
    const repoPrefix = /([\w.-]+)\/([\w.-]+)\s*$/.exec(before);
    if (repoPrefix) {
      if (!(sameRepo(repoPrefix[1]!, ref.owner) && sameRepo(repoPrefix[2]!, ref.repo))) continue;
    } else if (index > 0 && /[\w#/]/.test(text[index - 1]!)) {
      continue;
    }
    candidates.push({ index, number: Number(match[1]) });
  }

  for (const candidate of candidates.sort((a, b) => a.index - b.index)) add(candidate.number);

  return found;
}
