"use client";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          padding: "32px 16px",
          fontFamily: '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
          background: "#f8f7f3",
          color: "#171614",
          lineHeight: 1.55,
        }}
      >
        <main
          role="alert"
          style={{
            maxWidth: "620px",
            margin: "32px auto",
            padding: "28px",
            background: "#ffffff",
            border: "1px solid #ddd9cf",
            borderRadius: "10px",
          }}
        >
          <h1 style={{ margin: "0 0 12px", fontSize: "26px", lineHeight: 1.2 }}>
            PubBug ran into an unexpected error
          </h1>
          <p style={{ margin: "0 0 16px", color: "#54524c" }}>
            Try reloading the page. If the problem continues, return to the home
            page or try again in a moment.
          </p>
          {error.digest && (
            <p
              style={{
                margin: "0 0 16px",
                fontSize: "13px",
                fontFamily: "ui-monospace, Menlo, monospace",
                color: "#54524c",
              }}
            >
              Error reference: <code>{error.digest}</code>
            </p>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "12px" }}>
            <button
              type="button"
              onClick={reset}
              style={{
                background: "#171614",
                color: "#ffffff",
                border: "none",
                borderRadius: "6px",
                padding: "9px 16px",
                fontSize: "14px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Try again
            </button>
            <a
              href="/"
              style={{
                display: "inline-flex",
                alignItems: "center",
                background: "#ffffff",
                color: "#171614",
                border: "1px solid #ddd9cf",
                borderRadius: "6px",
                padding: "9px 16px",
                fontSize: "14px",
                fontWeight: 500,
                textDecoration: "none",
              }}
            >
              Back to PubBug
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
