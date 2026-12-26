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
      <h1>This view failed to load</h1>
      <p>
        Try again in a moment. The community service or a scholarly index may
        be busy.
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
