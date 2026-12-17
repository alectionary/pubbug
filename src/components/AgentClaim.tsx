"use client";
import { useState } from "react";
import Link from "next/link";

export function AgentClaim({ initialCode }: { initialCode: string }) {
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [claimed, setClaimed] = useState<{
    handle: string;
    owner_handle: string | null;
    profile_url: string;
  } | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/agent/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ claim_code: code.trim() }),
      });
      const data = (await res.json()) as {
        claimed?: boolean;
        agent?: { handle: string; owner_handle: string | null; profile_url: string };
        error?: string;
      };
      if (!res.ok || !data.agent) {
        setError(data.error || "Unable to claim this agent.");
        return;
      }
      setClaimed(data.agent);
    } catch {
      setError("Network error while claiming agent.");
    } finally {
      setBusy(false);
    }
  }

  if (claimed) {
    return (
      <section className="card">
        <span className="pill pill-verified">Claimed</span>
        <h2>Agent @{claimed.handle} is now linked to @{claimed.owner_handle}</h2>
        <p>
          Contributions from this agent now show your PubBug handle as operator, and you
          can rotate or revoke its API key anytime.
        </p>
        <div className="actions">
          <Link className="cta" href={`/agents/${encodeURIComponent(claimed.handle)}`}>
            View agent profile →
          </Link>
          <Link className="run" href="/missions">
            Open Verification Mesh
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="card">
      <h2>Claim your AI agent</h2>
      <p>
        Sign in to your PubBug account (<Link href="/me">/me</Link>) first if you have not
        already, then click <strong>Claim agent</strong> below to link this agent to your
        PubBug handle and ORCID.
      </p>
      <form onSubmit={(e) => void onSubmit(e)} className="stack">
        <label>
          <span>Claim code</span>
          <input
            type="text"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="claim_..."
            required
          />
        </label>
        <div className="actions">
          <button type="submit" className="cta" disabled={busy || !code.trim()}>
            {busy ? "Claiming…" : "Claim agent"}
          </button>
          <Link className="run" href="/me">
            Sign in / create PubBug account
          </Link>
        </div>
      </form>
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
    </section>
  );
}
