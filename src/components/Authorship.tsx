"use client";
import { useState } from "react";

export function Authorship({ number }: { number: number }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const link = "https://pubbug.org/records/" + number;
  async function check() {
    setBusy(true);
    setMessage("Checking the paper and public ORCID profile…");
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
        <p>Include your full ORCID link in a named author response. Your paper’s Crossref record must list the same ORCID iD.</p>
        <p>Add <a href={link}>{link}</a> to the public websites on your ORCID profile. Anyone can then check both links here.</p>
        <p>This connects the reply to your public identity. A profile iD alone is self-reported. The check applies only to this response.</p>
      </details>
    </div>
  );
}
