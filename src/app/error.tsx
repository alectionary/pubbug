"use client";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="not-found-box" role="alert">
      <h1>Something went wrong loading this view</h1>
      <p>
        Try reloading the view. If the problem persists, the community service
        or upstream scholarly index may be temporarily busy.
      </p>
      {error.digest && (
        <p className="inline-meta">
          Error reference: <code>{error.digest}</code>
        </p>
      )}
      <div className="actions">
        <button type="button" onClick={reset}>
          Try again
        </button>
        <a className="run" href="/">
          Back to PubBug
        </a>
      </div>
    </div>
  );
}
