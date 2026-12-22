import type { InvestigationReport } from "@issuelore/engine";

import { minimizeReport, validateStoredReport } from "./report-guard";

export const RECENT_KEY = "issuelore.recent.v1";
export const RECENT_LIMIT = 5;
export const RECENT_BYTES = 100 * 1024;

export type RecentEntry = {
  version: 1;
  savedAt: string;
  input: string;
  repo: string;
  number: number;
  title: string;
  state: string;
  report: InvestigationReport;
};

export type RecentProblem = "unavailable" | "corrupted" | "dropped" | "oversized" | null;
export type RecentLoad = { entries: RecentEntry[]; problem: RecentProblem };
export type RecentSave = {
  saved: boolean;
  reason: "unavailable" | "oversized" | "quota" | "invalid" | null;
  entries: RecentEntry[];
  dropped: number;
};

function getStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function isValidDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function validateEntry(value: unknown): RecentEntry | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const entry = value as Record<string, unknown>;
  if (entry.version !== 1 || !isValidDate(entry.savedAt)) return null;
  const report = validateStoredReport(entry.report);
  if (!report) return null;
  return {
    version: 1,
    savedAt: entry.savedAt,
    input: report.input.canonical,
    repo: `${report.issue.ref.owner}/${report.issue.ref.repo}`,
    number: report.issue.ref.number,
    title: report.issue.title,
    state: report.issue.state,
    report,
  };
}

export function loadRecent(): RecentLoad {
  const storage = getStorage();
  if (!storage) return { entries: [], problem: "unavailable" };
  let raw: string | null;
  try {
    raw = storage.getItem(RECENT_KEY);
  } catch {
    return { entries: [], problem: "unavailable" };
  }
  if (!raw) return { entries: [], problem: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { entries: [], problem: "corrupted" };
  }
  if (typeof parsed !== "object" || parsed === null) return { entries: [], problem: "corrupted" };
  const payload = parsed as Record<string, unknown>;
  if (payload.version !== 1 || !Array.isArray(payload.entries)) {
    return { entries: [], problem: "corrupted" };
  }

  const valid: RecentEntry[] = [];
  let dropped = 0;
  for (const candidate of payload.entries) {
    const entry = validateEntry(candidate);
    if (entry) valid.push(entry);
    else dropped++;
  }
  if (valid.length > RECENT_LIMIT) {
    dropped += valid.length - RECENT_LIMIT;
    valid.length = RECENT_LIMIT;
  }

  let oversized = false;
  while (
    valid.length > 0 &&
    byteLength(JSON.stringify({ version: 1, entries: valid })) > RECENT_BYTES
  ) {
    valid.pop();
    oversized = true;
  }

  return {
    entries: valid,
    problem: oversized ? "oversized" : dropped > 0 ? "dropped" : null,
  };
}

export function saveRecent(report: InvestigationReport, savedAt: string): RecentSave {
  const storage = getStorage();
  const existing = loadRecent().entries;
  if (!storage) return { saved: false, reason: "unavailable", entries: existing, dropped: 0 };

  const minimized = minimizeReport(report);
  if (!validateStoredReport(minimized)) {
    return { saved: false, reason: "invalid", entries: existing, dropped: 0 };
  }

  const entry: RecentEntry = {
    version: 1,
    savedAt,
    input: minimized.input.canonical,
    repo: `${minimized.issue.ref.owner}/${minimized.issue.ref.repo}`,
    number: minimized.issue.ref.number,
    title: minimized.issue.title,
    state: minimized.issue.state,
    report: minimized,
  };

  const entries = [
    entry,
    ...existing.filter((old) => old.report.input.canonical !== minimized.input.canonical),
  ].slice(0, RECENT_LIMIT);

  if (byteLength(JSON.stringify({ version: 1, entries: [entry] })) > RECENT_BYTES) {
    return { saved: false, reason: "oversized", entries: existing, dropped: 0 };
  }

  let dropped = 0;
  while (entries.length > 1 && byteLength(JSON.stringify({ version: 1, entries })) > RECENT_BYTES) {
    entries.pop();
    dropped++;
  }

  try {
    storage.setItem(RECENT_KEY, JSON.stringify({ version: 1, entries }));
    return { saved: true, reason: null, entries, dropped };
  } catch {
    return { saved: false, reason: "quota", entries: existing, dropped: 0 };
  }
}

export function clearRecent(): boolean {
  const storage = getStorage();
  if (!storage) return false;
  try {
    storage.removeItem(RECENT_KEY);
    return true;
  } catch {
    return false;
  }
}
