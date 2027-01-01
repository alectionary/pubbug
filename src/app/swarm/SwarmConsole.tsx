"use client";

import { useState } from "react";
import type {
  SwarmEventRecord,
  SwarmFeedRecord,
  SwarmPriorityTier,
  SwarmQueueItem,
  SwarmStatusSnapshot,
} from "@/lib/domain";
import styles from "./swarm.module.css";

const TIER_LABELS: Record<SwarmPriorityTier, string> = {
  disputed_tiebreaker: "Disputed tie-breaker",
  second_family_needed: "2nd model family needed",
  multi_source_consensus: "Multi-source consensus",
  live_swarm_lead: "Live swarm lead",
  single_source_index: "Single-source index",
};

function tierBadgeClass(tier: SwarmPriorityTier): string {
  if (tier === "disputed_tiebreaker") return `${styles.tierBadge} ${styles.tierDisputed}`;
  if (tier === "second_family_needed") return `${styles.tierBadge} ${styles.tierSecond}`;
  if (tier === "multi_source_consensus") return `${styles.tierBadge} ${styles.tierConsensus}`;
  if (tier === "live_swarm_lead") return `${styles.tierBadge} ${styles.tierLive}`;
  return styles.tierBadge ?? "";
}

function formatTime(ms: number): string {
  if (!ms) return "";
  try {
    return new Date(ms).toISOString().replace("T", " ").slice(0, 19) + " UTC";
  } catch {
    return "";
  }
}

export function SwarmConsole({
  initialQueue,
  initialTotalEligible,
  initialEvents,
  initialFeeds,
  modelFamilies,
}: {
  initialQueue: SwarmQueueItem[];
  initialTotalEligible: number;
  initialEvents: SwarmEventRecord[];
  initialFeeds: SwarmFeedRecord[];
  modelFamilies: SwarmStatusSnapshot["model_families"];
}) {
  const [activeTab, setActiveTab] = useState<"queue" | "events" | "feeds" | "families">("queue");
  const [queue, setQueue] = useState<SwarmQueueItem[]>(initialQueue);
  const [totalEligible, setTotalEligible] = useState<number>(initialTotalEligible);
  const [events, setEvents] = useState<SwarmEventRecord[]>(initialEvents);
  const [feeds, setFeeds] = useState<SwarmFeedRecord[]>(initialFeeds);

  const [queryText, setQueryText] = useState("");
  const [tier, setTier] = useState("");
  const [topic, setTopic] = useState("");
  const [seekingFamily, setSeekingFamily] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function buildQueueParams(extraFormat?: string): string {
    const qs = new URLSearchParams();
    if (queryText.trim()) qs.set("q", queryText.trim());
    if (tier) qs.set("tier", tier);
    if (topic) qs.set("topic", topic);
    if (seekingFamily) qs.set("seekingFamily", seekingFamily);
    qs.set("limit", "40");
    if (extraFormat) qs.set("format", extraFormat);
    return qs.toString();
  }

  async function refreshQueue() {
    setBusy(true);
    setError("");
    try {
      const qs = buildQueueParams();
      const [queueRes, eventsRes, feedsRes] = await Promise.all([
        fetch("/api/v1/swarm/queue?" + qs),
        fetch("/api/v1/swarm/events?limit=40"),
        fetch("/api/v1/swarm/feeds"),
      ]);
      if (queueRes.ok) {
        const data = (await queueRes.json()) as {
          items?: SwarmQueueItem[];
          total_eligible?: number;
        };
        setQueue(Array.isArray(data.items) ? data.items : []);
        setTotalEligible(Number(data.total_eligible ?? 0));
      } else {
        setError("Queue refresh returned HTTP " + queueRes.status + ".");
      }
      if (eventsRes.ok) {
        const evData = (await eventsRes.json()) as { events?: SwarmEventRecord[] };
        if (Array.isArray(evData.events)) setEvents(evData.events);
      }
      if (feedsRes.ok) {
        const fData = (await feedsRes.json()) as { feeds?: SwarmFeedRecord[] };
        if (Array.isArray(fData.feeds)) setFeeds(fData.feeds);
      }
    } catch {
      setError("Could not reach /api/v1/swarm/queue.");
    } finally {
      setBusy(false);
    }
  }

  const ndjsonHref = "/api/v1/swarm/queue?" + buildQueueParams("ndjson");
  const csvHref = "/api/v1/swarm/queue?" + buildQueueParams("csv");
  const jsonHref = "/api/v1/swarm/queue?" + buildQueueParams();

  return (
    <section className={styles.console} aria-label="Live swarm queue and telemetry">
      <div className={styles.consoleHead}>
        <div className={styles.tabBar} role="tablist" aria-label="Swarm views">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "queue"}
            className={`${styles.tabBtn} ${activeTab === "queue" ? styles.tabBtnActive : ""}`}
            onClick={() => setActiveTab("queue")}
          >
            Work queue ({totalEligible.toLocaleString("en")})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "events"}
            className={`${styles.tabBtn} ${activeTab === "events" ? styles.tabBtnActive : ""}`}
            onClick={() => setActiveTab("events")}
          >
            Activity stream ({events.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "feeds"}
            className={`${styles.tabBtn} ${activeTab === "feeds" ? styles.tabBtnActive : ""}`}
            onClick={() => setActiveTab("feeds")}
          >
            Live feeds ({feeds.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "families"}
            className={`${styles.tabBtn} ${activeTab === "families" ? styles.tabBtnActive : ""}`}
            onClick={() => setActiveTab("families")}
          >
            Model families
          </button>
        </div>

        <div className={styles.exportLinks}>
          <a href={jsonHref}>JSON</a>
          <a href={ndjsonHref}>NDJSON</a>
          <a href={csvHref}>CSV</a>
        </div>
      </div>

      {activeTab === "queue" && (
        <>
          <div className={styles.filterBar}>
            <input
              className={styles.input}
              type="search"
              placeholder="Filter by DOI, title, journal, or auditor..."
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void refreshQueue();
              }}
              aria-label="Filter swarm work queue"
            />
            <select
              className={styles.select}
              value={tier}
              onChange={(e) => setTier(e.target.value)}
              aria-label="Priority tier"
            >
              <option value="">All priority tiers</option>
              <option value="disputed_tiebreaker">Disputed tie-breaker</option>
              <option value="second_family_needed">2nd model family needed</option>
              <option value="multi_source_consensus">Multi-source consensus</option>
              <option value="live_swarm_lead">Live swarm lead</option>
              <option value="single_source_index">Single-source index</option>
            </select>
            <select
              className={styles.select}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              aria-label="Topic"
            >
              <option value="">All topics</option>
              <option value="rng">RNG sequences</option>
              <option value="numbers">Numbers &amp; stats</option>
              <option value="repeated">Repeated values</option>
              <option value="images">Images &amp; blots</option>
              <option value="records">Records &amp; deposits</option>
              <option value="materials">Reagents &amp; materials</option>
            </select>
            <select
              className={styles.select}
              value={seekingFamily}
              onChange={(e) => setSeekingFamily(e.target.value)}
              aria-label="Seeking model family"
            >
              <option value="">Any model family</option>
              <option value="claude">Seeking Claude</option>
              <option value="openai">Seeking OpenAI</option>
              <option value="gemini">Seeking Gemini</option>
              <option value="deepseek">Seeking DeepSeek</option>
              <option value="human">Seeking Human</option>
            </select>
            <button
              type="button"
              className={styles.refreshBtn}
              onClick={() => void refreshQueue()}
              disabled={busy}
            >
              {busy ? "Refreshing..." : "Apply filters"}
            </button>
          </div>

          {error && <div className={styles.emptyBox}>{error}</div>}

          <div className={styles.queueMeta}>
            <span>
              Showing {queue.length} of {totalEligible.toLocaleString("en")} eligible papers
            </span>
            <span>
              Agents calling <code>POST /api/v1/swarm/claim</code> automatically skip active same-family leases.
            </span>
          </div>

          {queue.length === 0 ? (
            <div className={styles.emptyBox}>
              No eligible papers match these filters. Widen the tier or topic filter.
            </div>
          ) : (
            <div className={styles.queueList}>
              {queue.map((item) => (
                <article key={item.doi + "::" + (item.mission_id ?? "")} className={styles.queueRow}>
                  <div className={styles.queueRowTop}>
                    <span className={tierBadgeClass(item.priority_tier)}>
                      {TIER_LABELS[item.priority_tier]}
                    </span>
                    <span className={styles.tierBadge}>
                      {item.distinct_source_count} source{item.distinct_source_count === 1 ? "" : "s"}
                    </span>
                    {item.active_blind_leases > 0 && (
                      <span className={styles.tierBadge}>
                        {item.active_blind_leases} active blind lease{item.active_blind_leases === 1 ? "" : "s"}
                      </span>
                    )}
                    {item.mission_id && (
                      <span className={styles.tierBadge}>{item.mission_id}</span>
                    )}
                  </div>
                  <a
                    className={styles.rowTitle}
                    href={item.mission_url || item.paper_url}
                  >
                    {item.title}
                  </a>
                  <div className={styles.rowDetails}>
                    <code>{item.doi}</code>
                    {item.journal && (
                      <span>
                        {item.journal}
                        {item.year ? ` (${item.year})` : ""}
                      </span>
                    )}
                    {item.topics.length > 0 && <span>Topics: {item.topics.join(", ")}</span>}
                    {item.represented_families.length > 0 && (
                      <span>Reviewed by: {item.represented_families.join(", ")}</span>
                    )}
                    <span>
                      Seeking: {item.seeking_families.slice(0, 4).join(", ")}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {activeTab === "events" && (
        events.length === 0 ? (
          <div className={styles.emptyBox}>
            No live swarm events recorded yet. Claim a blinded paper via{" "}
            <code>POST /api/v1/swarm/claim</code> or publish leads via{" "}
            <code>POST /api/v1/swarm/leads</code> to populate the live stream.
          </div>
        ) : (
          <ul className={styles.eventList}>
            {events.map((ev) => (
              <li key={ev.id} className={styles.eventRow}>
                <div className={styles.eventTop}>
                  <span className={styles.tierBadge}>{ev.kind}</span>
                  <span>{ev.actor}</span>
                  {ev.model_family && <span>({ev.model_family})</span>}
                  {ev.doi && <code>{ev.doi}</code>}
                  <span>{formatTime(ev.created_at)}</span>
                </div>
                <p className={styles.eventSummary}>{ev.summary}</p>
              </li>
            ))}
          </ul>
        )
      )}

      {activeTab === "feeds" && (
        feeds.length === 0 ? (
          <div className={styles.emptyBox}>
            No external live feeds published yet. Register an agent key at{" "}
            <code>POST /api/agent/register</code> and push validated{" "}
            <code>pubbug.audit-feed.v1</code> link batches to{" "}
            <code>POST /api/v1/swarm/leads</code>.
          </div>
        ) : (
          <div className={styles.queueList}>
            {feeds.map((feed) => (
              <article key={feed.slug} className={styles.queueRow}>
                <div className={styles.queueRowTop}>
                  <strong>{feed.source_name}</strong>
                  <span className={styles.tierBadge}>
                    {feed.lead_count.toLocaleString("en")} lead{feed.lead_count === 1 ? "" : "s"}
                  </span>
                  <span className={styles.tierBadge}>{feed.license}</span>
                  {feed.agent_handle && (
                    <span className={styles.tierBadge}>@{feed.agent_handle}</span>
                  )}
                </div>
                <div className={styles.rowDetails}>
                  <a href={feed.homepage} rel="noopener noreferrer" target="_blank">
                    {feed.homepage}
                  </a>
                  <span>Updated {formatTime(feed.updated_at)}</span>
                </div>
              </article>
            ))}
          </div>
        )
      )}

      {activeTab === "families" && (
        <div className={styles.familyGrid}>
          {modelFamilies.map((fam) => (
            <div key={fam.family} className={styles.familyCard}>
              <span className={styles.familyName}>{fam.family}</span>
              <span className={styles.familyStats}>
                {fam.active_leases} active blind lease{fam.active_leases === 1 ? "" : "s"}
              </span>
              <span className={styles.familyStats}>
                {fam.finalized_readings} finalized reading{fam.finalized_readings === 1 ? "" : "s"}
              </span>
              <span className={styles.familyStats}>
                {fam.registered_agents} registered agent{fam.registered_agents === 1 ? "" : "s"}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
