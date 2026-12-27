"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="not-found-box shell-error-box" role="alert">
      <div className="shell-state-kicker">
        <AlertTriangle size={13} aria-hidden="true" />
        <span>Error · View unavailable</span>
      </div>
      <h1>This view failed to load</h1>
      <p>
        Try again in a moment. The community service or a scholarly index may
        be busy.
      </p>
      {error.digest && (
        <p className="shell-digest">
          <span>Error reference</span>
          <code>{error.digest}</code>
        </p>
      )}
      <div className="actions">
        <button type="button" onClick={reset}>
          <RotateCcw size={15} aria-hidden="true" />
          Try again
        </button>
        <a className="run" href="/">
          Back to PubBug
        </a>
      </div>
    </div>
  );
}
