"use client";

import { useEffect, useState } from "react";

type Comparison<T> = {
  value: T;
  location: "browser" | "tab" | "tab-with-previous";
};

export function useReviewBaseline<T>(key: string, read: () => T | undefined) {
  const [comparison, setComparison] = useState<Comparison<T>>();
  const [baselineError, setBaselineError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      const saved = read();
      if (saved) setComparison((current) => current ?? { value: saved, location: "browser" });
    }, 0);
    return () => clearTimeout(timer);
  }, [read]);

  function storeBaseline(value: T) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      setComparison({ value, location: "browser" });
      setBaselineError("");
    } catch {
      const previous = comparison && comparison.location !== "tab";
      setComparison({ value, location: previous ? "tab-with-previous" : "tab" });
      setBaselineError(
        previous
          ? "The browser couldn’t save this update. This tab uses the new baseline. Reloading will bring back the previous one."
          : "The browser couldn’t save the baseline. You can compare drafts in this tab until you close or reload it.",
      );
    }
  }

  function forgetBaseline() {
    if (comparison?.location !== "tab") {
      try {
        localStorage.removeItem(key);
      } catch {
        setBaselineError("The browser couldn’t remove the saved baseline. Allow site storage and try Forget baseline again.");
        return;
      }
    }
    setComparison(undefined);
    setBaselineError("");
  }

  return {
    baseline: comparison?.value,
    savedInBrowser: comparison?.location === "browser",
    baselineError,
    storeBaseline,
    forgetBaseline,
  };
}
