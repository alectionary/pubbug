"use client";
import { useState } from "react";

export function Authorship({ number }: { number: number }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const link = "https://pubbug.org/records/" + number;
  async function check() {
    setBusy(true);
    setMessage("Checking paper and ORCID profile…");
    try {
      const response = await fetch("/api/authorship?record=" + number, { cache: "no-store" });
      const result: { message?: string } = await response.json();
      setMessage(result.message || "Check unavailable. Authorship remains self-declared.");
    } catch {
      setMessage("Check unavailable. Authorship remains self-declared.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div style={{ overflowWrap: "anywhere", marginBlock: 10 }}>
      <button className="run" type="button" disabled={busy} onClick={check}>
        Check ORCID and paper
      </button>{" "}
      <span role="status">{message}</span>
      <details>
        <summary style={{ cursor: "pointer", paddingBlock: 8 }}>How authors can confirm this response</summary>
        <p>1. Post a named author response with your ORCID link (matching the paper’s Crossref ORCID iD).</p>
        <p>2. Add <a href={link}>{link}</a> to your public ORCID websites so anyone can verify both links here.</p>
        <p>An ORCID iD alone is self-reported. This check confirms only this reply.</p>
      </details>
    </div>
  );
}
