"use client";
import { useEffect, useRef, useState } from "react";
import { Check, Copy as CopyIcon } from "lucide-react";

export function Copy({
  value,
  label = "Copy JSON",
  className = "run",
}: {
  value: string | (() => string);
  label?: string | undefined;
  className?: string | undefined;
}) {
  const [msg, set] = useState("");
  const [manual, setManual] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copied = msg === "Copied";

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <>
      <button
        type="button"
        className={className}
        style={{ minHeight: 44 }}
        data-copied={copied ? "true" : "false"}
        onClick={async () => {
          const content = typeof value === "function" ? value() : value;
          try {
            await navigator.clipboard.writeText(content);
            setManual("");
            set("Copied");
            if (timerRef.current !== null) clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => {
              set("");
              timerRef.current = null;
            }, 2600);
          } catch {
            setManual(content);
          }
        }}
      >
        {copied ? (
          <Check size={14} aria-hidden="true" />
        ) : (
          <CopyIcon size={14} aria-hidden="true" />
        )}
        {msg || label}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {copied ? "Copied to clipboard" : ""}
      </span>
      {manual && (
        <label className="manual-copy">
          Clipboard unavailable. Select and copy the text below.
          <textarea
            readOnly
            rows={4}
            value={manual}
            onFocus={(e) => e.currentTarget.select()}
          />
          <button type="button" className="run" onClick={() => setManual("")}>
            Close
          </button>
        </label>
      )}
    </>
  );
}
