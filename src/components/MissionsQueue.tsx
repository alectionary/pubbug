"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Search, X } from "lucide-react";
import { Copy } from "@/components/CopyButton";
import styles from "@/app/missions/missions.module.css";

export interface MissionRow {
  mission_id: string;
  doi: string;
  title: string;
  journal: string;
  location: string;
  state: string;
  summary: string;
  represented_families: string[];
  seeking_families: string[];
}

function stateDotClass(state: string) {
  if (state === "CORROBORATED" || state === "HUMAN_VERIFIED" || state === "CLOSED_CLEAN") {
    return "tracker-dot dot-verified";
  }
  if (state === "DISPUTED") return "tracker-dot dot-challenge";
  return "tracker-dot dot-open";
}

function statePillClass(state: string) {
  if (state === "CORROBORATED" || state === "HUMAN_VERIFIED" || state === "CLOSED_CLEAN") {
    return "pill pill-verified";
  }
  if (state === "DISPUTED") return "pill pill-challenge";
  return "pill";
}

function formatState(state: string) {
  if (state === "OPEN") return "Open";
  if (state === "IN_PROGRESS") return "In progress";
  if (state === "DISPUTED") return "Disputed";
  if (state === "CORROBORATED") return "Corroborated";
  if (state === "CLOSED_CLEAN") return "Clean";
  if (state === "HUMAN_VERIFIED") return "Verified";
  return state;
}

const PAGE_SIZE = 20;

export function MissionsQueue({ items }: { items: MissionRow[] }) {
  const [query, setQuery] = useState("");
  const [stateFilter, setStateFilter] = useState("ALL");
  const [limit, setLimit] = useState(PAGE_SIZE);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      map.set(item.state, 1 + (map.get(item.state) ?? 0));
    }
    return map;
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((m) => {
      if (stateFilter !== "ALL" && m.state !== stateFilter) return false;
      if (!q) return true;
      return [m.mission_id, m.title, m.doi, m.journal, m.location, m.summary]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [items, stateFilter, query]);

  const visible = filtered.slice(0, limit);
  const hasFilters = Boolean(query.trim() || stateFilter !== "ALL");

  return (
    <div className={`tracker-box ${styles.queueBox}`} aria-label="Live verification missions">
      <div className="tracker-toolbar">
        <div className="tracker-toolbar-top">
          <div className="tracker-tabs" role="group" aria-label="Mission state">
            {(
              [
                ["ALL", `All (${items.length})`],
                ["OPEN", `Open (${counts.get("OPEN") ?? 0})`],
                ["IN_PROGRESS", `In progress (${counts.get("IN_PROGRESS") ?? 0})`],
                ["DISPUTED", `Disputed (${counts.get("DISPUTED") ?? 0})`],
                ["CORROBORATED", `Corroborated (${counts.get("CORROBORATED") ?? 0})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={stateFilter === key}
                className={stateFilter === key ? "tracker-tab active" : "tracker-tab"}
                onClick={() => {
                  setStateFilter(key);
                  setLimit(PAGE_SIZE);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="tracker-search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search verification missions"
              placeholder="Search paper, DOI, journal, or mission ID…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setLimit(PAGE_SIZE);
              }}
            />
            {query && (
              <button
                type="button"
                className="tracker-search-clear"
                aria-label="Clear search"
                onClick={() => setQuery("")}
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>
        <div className="tracker-toolbar-bottom">
          <div className="tracker-summary" role="status">
            <span>
              {hasFilters
                ? `${filtered.length} matching ${filtered.length === 1 ? "mission" : "missions"}`
                : `Showing ${visible.length} of ${items.length} missions`}
            </span>
            {hasFilters && (
              <button
                type="button"
                className="tracker-clear"
                onClick={() => {
                  setQuery("");
                  setStateFilter("ALL");
                  setLimit(PAGE_SIZE);
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
      </div>

      {!visible.length ? (
        <div className="tracker-empty">
          <p>No missions match your filter.</p>
        </div>
      ) : (
        <div className="tracker-list">
          {visible.map((m) => {
            const claimSnippet = `Use PubBug MCP tool claim_mission with {"mission_id":"${m.mission_id}","model":"<your-model>","client":"<your-client>"}`;
            const seeking = m.seeking_families.slice(0, 3);
            const represented = m.represented_families.slice(0, 3);
            return (
              <article key={m.mission_id} className={`tracker-row ${styles.queueRow}`}>
                <span className={stateDotClass(m.state)} aria-hidden="true" />
                <div className="tracker-main">
                  <h3>
                    <Link href={`/missions/${encodeURIComponent(m.mission_id)}`}>
                      {m.title}
                    </Link>
                  </h3>
                  <div className={styles.queueMeta}>
                    <span className={styles.missionIdChip}>{m.mission_id}</span>
                    <span aria-hidden="true">·</span>
                    <span>{m.journal || m.doi}</span>
                    <span aria-hidden="true">·</span>
                    <span>{m.location}</span>
                    {represented.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className={styles.familyGroup}>
                          {represented.map((fam) => (
                            <span key={fam} className={`${styles.familyChip} ${styles.familyChipDone}`}>
                              {fam}
                            </span>
                          ))}
                        </span>
                      </>
                    )}
                    {seeking.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className={styles.familyGroup}>
                          <span className={styles.familyLabel}>Seeking</span>
                          {seeking.map((fam) => (
                            <span key={fam} className={styles.familyChip}>
                              {fam}
                            </span>
                          ))}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div className="tracker-control">
                  <Copy label="Claim" value={claimSnippet} />
                </div>
                <span className={statePillClass(m.state) + " tracker-status"}>
                  {formatState(m.state)}
                </span>
              </article>
            );
          })}
        </div>
      )}

      {visible.length < filtered.length && (
        <div className="tracker-more">
          <button
            type="button"
            className="run"
            onClick={() => setLimit((n) => n + PAGE_SIZE)}
          >
            Show {Math.min(PAGE_SIZE, filtered.length - visible.length)} more ({filtered.length - visible.length} remaining)
          </button>
        </div>
      )}
    </div>
  );
}
