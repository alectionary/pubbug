"use client";

export default function Error({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="not-found-box" role="alert">
      <span className="kicker">Unexpected error</span>
      <h1>Something went wrong loading this view</h1>
      <p>
        Try reloading the view. If the problem persists, the community service
        or upstream scholarly index may be temporarily busy.
      </p>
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
