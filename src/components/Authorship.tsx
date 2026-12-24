"use client";
import { useState } from "react";
export function Authorship({ number }: { number: number }) {
  const [message, set] = useState("");
  return (
    <div>
      <button
        className="run"
        type="button"
        onClick={async () => {
          set("Checking public records…");
          try {
            set((await (await fetch("/api/authorship?record=" + number)).json()).message);
          } catch {
            set("Check unavailable.");
          }
        }}
      >
        Check ORCID and paper
      </button>{" "}
      <span role="status">{message}</span>
    </div>
  );
}
