import { useCallback, useState } from "react";
import type { InvestigationReport } from "@issuelore/engine";

import { clearRecent, loadRecent, saveRecent, type RecentLoad } from "../lib/recent-store";

const REASONS: Record<string, string> = {
  oversized: "This report is too large to save locally (100 KB cap). It is still shown.",
  quota: "Local storage is full. Clear recent investigations or free browser space.",
  unavailable: "Local storage is unavailable in this browser.",
  invalid: "This report failed local validation and was not saved. It is still shown.",
};

export function useRecentInvestigations() {
  const [load, setLoad] = useState<RecentLoad>(() => loadRecent());
  const [notice, setNotice] = useState<string | null>(null);

  const record = useCallback((report: InvestigationReport) => {
    const result = saveRecent(report, new Date().toISOString());
    setLoad(loadRecent());
    if (!result.saved && result.reason) setNotice(REASONS[result.reason] ?? null);
    else if (result.dropped > 0)
      setNotice(
        `${result.dropped} older investigation(s) were dropped to stay under the 100 KB cap.`,
      );
    else setNotice(null);
  }, []);

  const clear = useCallback(() => {
    clearRecent();
    setLoad({ entries: [], problem: null });
    setNotice(null);
  }, []);

  return { ...load, notice, record, clear, setNotice };
}
