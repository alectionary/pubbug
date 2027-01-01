"use client";
import { useState } from "react";
import { Shuffle } from "lucide-react";
import { studioLink } from "@/lib/assignment";
import { count } from "@/lib/participation";
import { Follow } from "./Following";
import { Invite } from "./Invite";
import { Review } from "./Review";
import { Replay } from "./Replay";
import type { Finding } from "./Findings";
import s from "./Investigation.module.css";

function ShareFindingLinks({ item }: { item: Pick<Finding, "path" | "title" | "slug" | "invitation"> }) {
  return (
    <div className={s.links}>
      <Invite question={item.invitation || item.title} url={"https://pubbug.org" + item.path} />
      <a href={"/api/og/" + encodeURIComponent(item.slug)} download={item.slug + ".png"}>
        Download share image
      </a>
    </div>
  );
}

export function InvestigationPicker({
  items,
  live,
  mode,
  start,
  loading,
}: {
  items: Finding[];
  live: boolean;
  mode: string;
  start: (next: string) => void;
  loading?: boolean | undefined;
}) {
  const [interest, filter] = useState("");
  const [checked, complete] = useState("");
  const [index, pick] = useState(0);
  const pool = items
    .filter((x) => x.eligible && (mode !== "quick" || x.proof))
    .toSorted((a, b) => Number(b.open) - Number(a.open));
  const options = pool.filter((x) => !interest || x.group === interest);
  const item = options[index % options.length];
  function switchMode(next: string) {
    complete("");
    pick(0);
    filter("");
    start(next);
  }
  return (
    <section className={s.picker} aria-label="Pick an investigation">
      <div className={s.tabs}>
        {([
          ["quick", "5 min · Check a number"],
          ["source", "30 min · Read the source"],
          ["agent", "Use my AI agent"],
        ] as const).map(([value, label]) => (
          <button key={value} aria-pressed={mode === value} onClick={() => switchMode(value)}>
            {label}
          </button>
        ))}
      </div>
      <div className={s.controls}>
        <select
          aria-label="Area of interest"
          value={interest}
          onChange={(e) => {
            filter(e.target.value);
            pick(0);
          }}
        >
          <option value="">All topics</option>
          {[...new Set(pool.map((x) => x.group))].map((group) => (
            <option key={group}>{group}</option>
          ))}
        </select>
        {options.length > 1 && (
          <button className="run" onClick={() => pick((index + 1) % options.length)}>
            <Shuffle size={14} />
            Another question
          </button>
        )}
      </div>
      {!live && <p>Saved cases only. Status may have changed.</p>}
      {loading && !item ? (
        <p role="status">Loading investigations…</p>
      ) : !item ? (
        <p>No matching questions. Try another filter.</p>
      ) : (
        <div key={item.path} aria-live="polite">
          <small>
            {item.journal} · {item.location} · {item.status}
          </small>
          {item.change && <a href={item.path + "#revision"}>{item.change}</a>}
          <h2>
            <a href={item.path}>{item.title}</a>
          </h2>
          {mode === "quick" && item.proof ? (
            <>
              <p>{item.lead}</p>
              {item.boundary && <p>{item.boundary}</p>}
              <Replay
                proof={item.proof}
                onRun={() => {
                  count("start");
                  count("finish");
                  complete(item.path);
                }}
              />
              {checked === item.path && (
                <div className={s.draft}>
                  <p>
                    Check units, rounding, and assumptions in the{" "}
                    <a href={item.source} target="_blank" rel="noreferrer">
                      original source
                    </a>
                    . Draft your calculation here; you can publish anonymously after signing in.
                  </p>
                  <Review
                    target={item.impact}
                    id={item.id}
                    source={item.source}
                    location={item.location}
                    question={item.question}
                    published={[]}
                    {...(item.community
                      ? {}
                      : { scope: { caseId: item.caseId, claimRevisionHash: item.hash } })}
                  />
                </div>
              )}
            </>
          ) : mode === "agent" ? (
            <>
              <p>
                Have your agent rerun the check and test alternatives. Verify its sources before
                sharing.
              </p>
              <div className={s.links}>
                {([
                  ["codex", "Codex"],
                  ["claude", "Claude"],
                  ["gemini", "Gemini"],
                  ["grok", "Grok Build"],
                  ["agy", "Antigravity"],
                ] as const).map(([agent, name]) => (
                  <a
                    key={agent}
                    className="cta"
                    onClick={() => count("agent_open")}
                    href={studioLink(item.slug) + "&agent=" + agent + "#load"}
                  >
                    Open in {name}
                  </a>
                ))}
              </div>
            </>
          ) : (
            <>
              <p>{item.question}</p>
              <p>Start at {item.location}. Record your reading before comparing with PubBug’s check.</p>
              <a className="cta" href={item.path + item.target}>
                Compare the evidence
              </a>
            </>
          )}
          <div className={s.links}>
            <a href={item.source} rel="noreferrer" target="_blank">
              Open source ↗
            </a>
            <a href={item.path + "#verify"}>Verify or challenge</a>
          </div>
          <Follow item={item} items={items} />
          <ShareFindingLinks item={item} />
        </div>
      )}
    </section>
  );
}
