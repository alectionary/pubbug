"use client";

import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import s from "@/app/pubpeer-alternatives/alternatives.module.css";

export type WorkflowFilterKey =
  | "all"
  | "math"
  | "browser"
  | "drafts"
  | "preprints"
  | "api";

export type AlternativePlatform = {
  id: string;
  name: string;
  domain: string;
  href: string;
  external: boolean;
  featured?: boolean;
  workflows: readonly Exclude<WorkflowFilterKey, "all">[];
  checks: string;
  privacy: string;
  integrations: string;
  cost: string;
  bestWhen: string;
};

const FILTERS: readonly { key: WorkflowFilterKey; label: string }[] = [
  { key: "all", label: "All tools" },
  { key: "math", label: "Math & data checks" },
  { key: "browser", label: "Zotero & Chrome" },
  { key: "drafts", label: "Private drafts" },
  { key: "preprints", label: "Preprint review" },
  { key: "api", label: "Open API & AI agents" },
];

type Props = {
  platforms: readonly AlternativePlatform[];
};

export function PubPeerAlternativesTable({ platforms }: Props) {
  const [active, setActive] = useState<WorkflowFilterKey>("all");

  const visible =
    active === "all"
      ? platforms
      : platforms.filter((item) => item.workflows.includes(active));

  return (
    <div>
      <div className={s.filterBar} role="group" aria-label="Filter alternatives by workflow">
        {FILTERS.map((filter) => {
          const filterKey = filter.key;
          const count =
            filterKey === "all"
              ? platforms.length
              : platforms.filter((item) => item.workflows.includes(filterKey)).length;
          const selected = active === filterKey;
          return (
            <button
              key={filterKey}
              type="button"
              className={selected ? `${s.filterBtn} ${s.filterBtnActive}` : s.filterBtn}
              aria-pressed={selected}
              onClick={() => setActive(filterKey)}
            >
              {filter.label} ({count})
            </button>
          );
        })}
      </div>

      <p className={s.srStatus} role="status" aria-live="polite">
        Showing {visible.length} of {platforms.length} post-publication review tools.
      </p>

      <div className={s.tableWrap}>
        <table className="reading-table">
          <thead>
            <tr>
              <th>Platform</th>
              <th>What it checks</th>
              <th>Privacy &amp; posting</th>
              <th>Browser, Zotero &amp; API</th>
              <th>Cost</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr
                key={row.id}
                className={row.featured ? s.highlightRow : undefined}
              >
                <td data-label="Platform">
                  <div className={s.toolName}>
                    {row.external ? (
                      <a
                        className={s.tableNameLink}
                        href={row.href}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {row.name}
                        <ArrowUpRight size={13} aria-hidden="true" />
                      </a>
                    ) : (
                      <a className={s.tableNameLink} href={row.href}>
                        {row.name}
                      </a>
                    )}
                  </div>
                  <div className={s.toolSub}>{row.domain}</div>
                </td>
                <td data-label="What it checks">
                  <div>{row.checks}</div>
                  <div className={s.bestWhen}>{row.bestWhen}</div>
                </td>
                <td data-label="Privacy and posting">{row.privacy}</td>
                <td data-label="Browser, Zotero and API">{row.integrations}</td>
                <td data-label="Cost">{row.cost}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
