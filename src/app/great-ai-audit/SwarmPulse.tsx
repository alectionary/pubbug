"use client";

import { useEffect, useState } from "react";
import styles from "./audit.module.css";

type LiveSwarmTotals = {
  missions_total: number;
  missions_in_progress: number;
  missions_human_verified: number;
  missions_closed_clean: number;
  missions_corroborated: number;
  unrechecked_consensus_papers: number;
  active_blind_leases: number;
};

export type SwarmPulseProps = {
  unrecheckedConsensus: number;
  ledgerCases: number;
  correctedCases: number;
  retractedCases: number;
};

const format = (n: number) => n.toLocaleString("en");

export function SwarmPulse({
  unrecheckedConsensus,
  ledgerCases,
  correctedCases,
  retractedCases,
}: SwarmPulseProps) {
  const [live, setLive] = useState<LiveSwarmTotals | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const res = await fetch("/api/v1/swarm/status", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) return;
        const payload = (await res.json()) as {
          totals?: LiveSwarmTotals;
        } | null;
        if (payload?.totals && typeof payload.totals.missions_total === "number") {
          setLive(payload.totals);
        }
      } catch {
        return;
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  const consensusCount =
    live?.unrechecked_consensus_papers ?? unrecheckedConsensus;
  const settledCount = live
    ? live.missions_human_verified +
      live.missions_corroborated +
      live.missions_closed_clean
    : 0;

  return (
    <div className={styles.pulseBar} aria-label="Live verification progress">
      <div className={styles.pulseMain}>
        <div className={styles.pulseKicker}>
          <span className={styles.pulseDot} aria-hidden="true" />
          <span>Closing the verification bottleneck</span>
        </div>
        <p className={styles.pulseText}>
          {live ? (
            <>
              PubBug&apos;s blind cross-model Swarm currently tracks{" "}
              <strong>{format(live.missions_total)} verification missions</strong>{" "}
              ({format(settledCount)} settled, including{" "}
              {format(live.missions_human_verified)} human-verified and{" "}
              {format(live.missions_closed_clean)} closed clean;{" "}
              {format(live.missions_in_progress)} in progress) alongside{" "}
              <strong>{format(ledgerCases)} open-script ledger cases</strong>{" "}
              ({format(correctedCases)} corrected, {format(retractedCases)}{" "}
              retracted) and{" "}
              <strong>{format(consensusCount)} un-rechecked</strong> multi-source
              leads.
            </>
          ) : (
            <>
              PubBug pairs{" "}
              <strong>{format(ledgerCases)} open-script ledger cases</strong>{" "}
              ({format(correctedCases)} corrected, {format(retractedCases)}{" "}
              retracted) with a blind cross-model Swarm working through{" "}
              <strong>{format(consensusCount)} un-rechecked</strong> multi-source
              leads under commit-reveal isolation before human review.
            </>
          )}
        </p>
      </div>
      <div className={styles.pulseActions}>
        <a className={styles.cardLink} href="/swarm">
          Open Swarm status
        </a>
        <a className={styles.cardLink} href="/outcomes">
          Corrections &amp; replies
        </a>
        <a className={styles.cardLink} href="/cases">
          All {format(ledgerCases)} ledger cases
        </a>
      </div>
    </div>
  );
}
