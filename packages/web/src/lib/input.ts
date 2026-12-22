import { parseIssueInput, type IssueRef } from "@issuelore/engine";

export type NormalizedInput = {
  ref: IssueRef;
  canonical: string;
  key: string;
  kind: "issue" | "pull_request";
};

/**
 * Reduces any accepted input form to one public identity. Query strings and
 * fragments are discarded; the issue/PR distinction from the URL path is kept.
 */
export function normalizeInput(raw: string): NormalizedInput {
  const parsed = parseIssueInput(raw);
  const base = `https://github.com/${parsed.ref.owner}/${parsed.ref.repo}`;
  const canonical =
    parsed.kind === "pull_request"
      ? `${base}/pull/${parsed.ref.number}`
      : `${base}/issues/${parsed.ref.number}`;
  return {
    ref: parsed.ref,
    canonical,
    key: `${parsed.ref.owner.toLowerCase()}/${parsed.ref.repo.toLowerCase()}#${parsed.ref.number}`,
    kind: parsed.kind,
  };
}
