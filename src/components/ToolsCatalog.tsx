"use client";

import { useRef, useState } from "react";
import { Search } from "lucide-react";
import { PrivacyBadge } from "./SurfaceChrome";
import type { PrivacyBoundary } from "@/lib/domain/surface-architecture";
import styles from "@/app/tools/tools.module.css";

type Tool = {
  slug: string;
  href: string;
  title: string;
  description: string;
  privacy?: PrivacyBoundary;
  inputs?: string;
  keywords?: string;
};

type Group = {
  id: string;
  title: string;
  description: string;
  items: Tool[];
};

const categories = {
  "Statistics & Math": ["percentage-checker", "grim-test", "p-value-checker", "f1-score-checker", "accuracy-checker", "ci-checker", "table-2x2-checker", "predictive-value-checker", "diagnostic-counts-checker", "pooled-percentage-checker", "statistical-consistency-checker", "meta-analysis-calculator", "workbench", "audit"],
  "Figures & Spectra": ["duplicate-spectrum-checker", "western-blot-duplication-checker", "lab", "source-data"],
  "Data & Code": ["f1-counts-checker", "overlap-checker", "machine-learning-data-leakage-checker", "lab", "supplements", "preflight", "source-data"],
  "Clinical & Survival": ["participant-flow-checker", "kaplan-meier-calculator", "clinical-trial-registration-checker", "diagnostic-counts-checker", "predictive-value-checker"],
  "Papers & Manuscripts": ["studio", "notebook", "preflight", "screen", "audit", "workbench", "lab"],
};

function normalize(text: string) {
  return text.toLowerCase().replace(/[-–—]/g, " ").replace(/×/g, "x");
}

export function ToolsCatalog({ groups }: { groups: Group[] }) {
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const terms = normalize(query.trim()).split(/\s+/);
  const filtered = Boolean(query.trim() || category);
  const shown = groups.map(group => ({
    ...group,
    items: group.items.filter(tool => {
      const topics = Object.entries(categories).filter(([, slugs]) => slugs.includes(tool.slug)).map(([name]) => name);
      if (category && !topics.includes(category)) return false;
      const text = normalize([tool.title, tool.description, tool.inputs, tool.keywords, ...topics].join(" "));
      return terms.every(term => text.includes(term));
    }),
  })).filter(group => group.items.length);
  const count = shown.reduce((total, group) => total + group.items.length, 0);

  return (
    <>
      <div className={styles.toolbar}>
        <label className={styles.search}>
          <Search size={18} aria-hidden="true" />
          <input ref={search} type="search" aria-label="Filter tools" placeholder="Search tools or file types" value={query} onChange={event => setQuery(event.target.value)} />
        </label>
        <select aria-label="Filter tools by category" value={category} onChange={event => setCategory(event.target.value)}>
          <option value="">All tools</option>
          {Object.keys(categories).map(name => <option key={name}>{name}</option>)}
        </select>
      </div>
      <div className={styles.shortcuts} aria-live="polite">
        {filtered ? (
          <>
            <span>{count ? count + (count === 1 ? " tool" : " tools") : "No tools match these filters."}</span>
            <button type="button" onClick={() => { setCategory(""); setQuery(""); search.current?.focus(); }}>Show all tools</button>
          </>
        ) : (
          <>
            <a href="#calculators">Calculators</a>
            <a href="#specific-checks-heading">Result checks</a>
            <a href="#workspaces-heading">Files and manuscripts</a>
          </>
        )}
      </div>
      {shown.map(group => (
        <section key={group.id} aria-labelledby={group.id} className={styles.section}>
          <h2 id={group.id}>{group.title}</h2>
          <p>{group.description}</p>
          <div className={styles.list}>
            {group.items.map(tool => (
              <a key={tool.href} href={tool.href} aria-labelledby={"name-" + tool.slug} aria-describedby={"description-" + tool.slug}>
                <h3 id={"name-" + tool.slug}>{tool.title}</h3>
                <p id={"description-" + tool.slug}>{tool.description}</p>
                {tool.privacy && (
                  <div className={styles.details}>
                    <PrivacyBadge boundary={tool.privacy} compact />
                    <span>{tool.inputs}</span>
                  </div>
                )}
              </a>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
