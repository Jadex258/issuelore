import { isValidSegment } from "../domain/identity";
import type { IssueRef, RepoRef } from "../domain/types";
import { InputError } from "../errors";

export type InputKind = "issue" | "pull_request";

export type ParsedIssueInput = {
  original: string;
  ref: IssueRef;
  kind: InputKind;
  canonical: string;
};

const MAX_INPUT_LENGTH = 2000;
const SHORT_FORM = /^([^/#\s]+)\/([^#\s]+)#(\d+)$/;
const SCHEMELESS_PATH = /^([^/\s]+)\/([^/\s]+)\/(issues|pull)\/(\d+)\/?$/;

function invalid(message: string, hint: string | null = null): never {
  throw new InputError("invalid_url", message, hint);
}

function parseNumber(raw: string): number {
  if (!/^\d+$/.test(raw)) invalid("The issue number must be a positive integer.");
  const number = Number(raw);
  if (!Number.isSafeInteger(number) || number <= 0)
    invalid("The issue number must be a positive integer.");
  return number;
}

function validateRepo(owner: string, repo: string): RepoRef {
  if (!isValidSegment(owner) || !isValidSegment(repo)) {
    invalid("That repository name contains unsupported characters.");
  }
  return { owner, repo };
}

export function parseIssueInput(raw: string): ParsedIssueInput {
  const original = raw;
  const trimmed = raw.trim();
  if (trimmed.length === 0) invalid("Enter a GitHub issue URL.");
  if (trimmed.length > MAX_INPUT_LENGTH)
    invalid("That input is too long to be a GitHub issue URL.");

  const short = SHORT_FORM.exec(trimmed);
  if (short) {
    const owner = short[1];
    const repo = short[2];
    const number = short[3];
    if (!owner || !repo || !number) invalid("Enter a GitHub issue URL.");
    const ref = { ...validateRepo(owner, repo), number: parseNumber(number) };
    return { original, ref, kind: "issue", canonical: `${ref.owner}/${ref.repo}#${ref.number}` };
  }

  if (/^#?\d+$/.test(trimmed)) {
    invalid("The repository is missing.", "Use a full URL or owner/repository#number.");
  }

  let candidate = trimmed;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) {
    const pathOnly = SCHEMELESS_PATH.exec(candidate);
    candidate = pathOnly ? `https://github.com/${candidate}` : `https://${candidate}`;
  }

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    invalid("That is not a valid URL.", "Example: https://github.com/owner/repository/issues/123");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    invalid("Only http and https GitHub URLs are supported.");
  }
  if (url.username || url.password) invalid("Credentials in a URL are not accepted.");
  if (url.port) invalid("Ports are not accepted.");
  const host = url.hostname.toLowerCase();
  if (host !== "github.com" && host !== "www.github.com") {
    invalid(
      "Only public github.com URLs are supported.",
      "GitHub Enterprise hosts are not supported.",
    );
  }

  const parts = url.pathname.split("/").filter((part) => part.length > 0);
  if (parts.length !== 4) {
    invalid(
      "That is not a GitHub issue URL.",
      "Example: https://github.com/owner/repository/issues/123",
    );
  }
  const [owner, repo, marker, numberRaw] = parts;
  if (!owner || !repo || !marker || !numberRaw) invalid("That is not a GitHub issue URL.");
  if (marker !== "issues" && marker !== "pull") {
    invalid("Expected an issue or pull request URL.", "The path must contain /issues/ or /pull/.");
  }

  const ref = { ...validateRepo(owner, repo), number: parseNumber(numberRaw) };
  const kind: InputKind = marker === "pull" ? "pull_request" : "issue";
  const canonical =
    kind === "issue"
      ? `https://github.com/${ref.owner}/${ref.repo}/issues/${ref.number}`
      : `https://github.com/${ref.owner}/${ref.repo}/pull/${ref.number}`;

  return { original, ref, kind, canonical };
}
