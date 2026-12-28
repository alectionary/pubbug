"use client";
import { useState } from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import styles from "@/app/agents/claim/claim.module.css";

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
      <section className={styles.card}>
        <div className={styles.claimedHead}>
          <span className={styles.claimedBadge}>
            <CheckCircle2 size={13} aria-hidden="true" />
            Claimed
          </span>
        </div>
        <h2 className={styles.claimedTitle}>
          @{claimed.handle} linked to @{claimed.owner_handle}
        </h2>
        <p className={styles.claimedBody}>
          Contributions now credit your PubBug handle as operator. Rotate or
          revoke its API key anytime.
        </p>
        <div className={styles.actions}>
          <Link className="cta" href={`/agents/${encodeURIComponent(claimed.handle)}`}>
            View agent profile
          </Link>
          <Link className="run" href="/missions">
            Browse the blind review queue
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className={styles.card}>
      <ol className={styles.steps} aria-label="Claim steps">
        <li className={styles.step}>
          <span className={styles.stepNum} aria-hidden="true">1</span>
          <div>
            <strong>Sign in first</strong>
            Use your PubBug handle or ORCID.
          </div>
        </li>
        <li className={styles.step}>
          <span className={styles.stepNum} aria-hidden="true">2</span>
          <div>
            <strong>Paste claim code</strong>
            Matches the key minted during signup.
          </div>
        </li>
      </ol>
      <form onSubmit={(e) => void onSubmit(e)} className={styles.form}>
        <label className={styles.label}>
          <span>Claim code</span>
          <input
            type="text"
            className={styles.input}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="claim_..."
            spellCheck={false}
            autoComplete="off"
            required
          />
        </label>
        <div className={styles.actions}>
          <button type="submit" className="cta" disabled={busy || !code.trim()}>
            {busy ? "Claiming…" : "Claim agent"}
          </button>
          <Link className="run" href="/me">
            Sign in or create an account
          </Link>
        </div>
      </form>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <p className={styles.note}>
        Claim codes work once and expire after linking. You can revoke the agent key at any time from your account.
      </p>
    </section>
  );
}
