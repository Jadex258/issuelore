import type { LifecycleState, Relevance } from "@issuelore/engine";

const dateFormatter = new Intl.DateTimeFormat("en", { dateStyle: "medium" });
const dateTimeFormatter = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatDate(iso: string | null): string {
  if (!iso) return "unknown";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "unknown" : dateFormatter.format(date);
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return "unknown";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "unknown" : dateTimeFormatter.format(date);
}

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function shortNumber(value: number): string {
  return new Intl.NumberFormat("en", { notation: "compact" }).format(value);
}

const LIFECYCLE: Record<LifecycleState, string> = {
  open: "Open",
  draft: "Draft",
  merged: "Merged",
  closed_unmerged: "Closed unmerged",
  unknown: "Unknown",
};

const RELEVANCE: Record<Relevance, string> = {
  implementation: "Implementation",
  documentation: "Documentation",
  mixed: "Mixed",
  test_only: "Test only",
  meta: "Meta",
  uncertain: "Uncertain",
};

export function lifecycleLabel(state: LifecycleState): string {
  return LIFECYCLE[state];
}

export function relevanceLabel(relevance: Relevance): string {
  return RELEVANCE[relevance];
}
