import { useCallback, useEffect, useRef } from "react";

export function readIssueParam(search: string): string | null {
  const value = new URLSearchParams(search).get("issue");
  return value && value.trim() ? value.trim() : null;
}

export function issueUrlFor(issue: string | null, pathname: string): string {
  if (!issue) return pathname;
  return `${pathname}?issue=${encodeURIComponent(issue)}`;
}

export function useUrlState(onPop: (issue: string | null) => void) {
  const onPopRef = useRef(onPop);
  onPopRef.current = onPop;

  useEffect(() => {
    const handler = () => onPopRef.current(readIssueParam(window.location.search));
    window.addEventListener("popstate", handler);
    return () => window.removeEventListener("popstate", handler);
  }, []);

  const push = useCallback((issue: string | null) => {
    const next = issueUrlFor(issue, window.location.pathname);
    const current = `${window.location.pathname}${window.location.search}`;
    if (next === current) return;
    window.history.pushState({}, "", next);
  }, []);

  return { push };
}
