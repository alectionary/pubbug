"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  Calculator,
  ClipboardCheck,
  FileCode2,
  GitFork,
  Layers,
  LayoutPanelTop,
  PieChart,
  Scale,
  ScanSearch,
  Search,
  Target,
  TrendingDown,
  X,
} from "lucide-react";
import styles from "@/app/tools/tools.module.css";

export type ToolCategory =
  | "All tools"
  | "Statistics & Math"
  | "Figures & Spectra"
  | "Data & Code"
  | "Clinical & Survival";

export interface CatalogToolItem {
  slug: string;
  title: string;
  description: string;
}

const CATEGORIES: readonly ToolCategory[] = [
  "All tools",
  "Statistics & Math",
  "Figures & Spectra",
  "Data & Code",
  "Clinical & Survival",
];

const TOOL_CATEGORY: Record<string, Exclude<ToolCategory, "All tools">> = {
  "participant-flow-checker": "Clinical & Survival",
  "diagnostic-counts-checker": "Statistics & Math",
  "f1-counts-checker": "Data & Code",
  "overlap-checker": "Data & Code",
  "pooled-percentage-checker": "Statistics & Math",
  "duplicate-spectrum-checker": "Figures & Spectra",
  "western-blot-duplication-checker": "Figures & Spectra",
  "machine-learning-data-leakage-checker": "Data & Code",
  "statistical-consistency-checker": "Statistics & Math",
  "meta-analysis-calculator": "Statistics & Math",
  "kaplan-meier-calculator": "Clinical & Survival",
  "clinical-trial-registration-checker": "Clinical & Survival",
};

function ToolIcon({ slug }: { slug: string }) {
  const props = { size: 16, strokeWidth: 1.75, "aria-hidden": true as const };
  switch (slug) {
    case "participant-flow-checker":
      return <GitFork {...props} />;
    case "diagnostic-counts-checker":
      return <LayoutPanelTop {...props} />;
    case "f1-counts-checker":
      return <Target {...props} />;
    case "overlap-checker":
      return <Layers {...props} />;
    case "pooled-percentage-checker":
      return <PieChart {...props} />;
    case "duplicate-spectrum-checker":
      return <Activity {...props} />;
    case "western-blot-duplication-checker":
      return <ScanSearch {...props} />;
    case "machine-learning-data-leakage-checker":
      return <FileCode2 {...props} />;
    case "statistical-consistency-checker":
      return <Calculator {...props} />;
    case "meta-analysis-calculator":
      return <Scale {...props} />;
    case "kaplan-meier-calculator":
      return <TrendingDown {...props} />;
    case "clinical-trial-registration-checker":
      return <ClipboardCheck {...props} />;
    default:
      return <Calculator {...props} />;
  }
}

export function ToolsCatalog({ tools }: { tools: readonly CatalogToolItem[] }) {
  const [category, setCategory] = useState<ToolCategory>("All tools");
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tools.filter((tool) => {
      if (category !== "All tools" && TOOL_CATEGORY[tool.slug] !== category) {
        return false;
      }
      if (!q) return true;
      return (
        tool.title.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
        (TOOL_CATEGORY[tool.slug] ?? "").toLowerCase().includes(q)
      );
    });
  }, [tools, category, query]);

  const isFiltered = category !== "All tools" || query.trim().length > 0;

  return (
    <>
      <div className={styles.toolbar}>
        <div
          className={styles.pills}
          role="group"
          aria-label="Filter tools by category"
        >
          {CATEGORIES.map((item) => {
            const active = category === item;
            return (
              <button
                key={item}
                type="button"
                className={active ? `${styles.pill} ${styles.pillActive}` : styles.pill}
                aria-pressed={active}
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            );
          })}
        </div>

        <div className={styles.searchWrap}>
          <Search
            size={14}
            strokeWidth={1.8}
            className={styles.searchIcon}
            aria-hidden="true"
          />
          <input
            type="search"
            className={styles.searchInput}
            placeholder="Filter tools..."
            aria-label="Filter tools"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query ? (
            <button
              type="button"
              className={styles.searchClear}
              aria-label="Clear filter"
              onClick={() => setQuery("")}
            >
              <X size={13} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <section
        className={`${styles.section} ${styles.sectionFirst}`}
        aria-labelledby="specific-checks-heading"
      >
        <div className={styles.sectionHead}>
          <div>
            <h2 id="specific-checks-heading" className={styles.sectionTitle}>
              Check a specific result
            </h2>
            <p className={styles.sectionMeta}>
              Have a paper instead? <a href="/validate">Look up its ID</a>,{" "}
              <a href="/validate?mode=pdf">open a PDF</a> or{" "}
              <a href="/validate?mode=text">paste a result</a>.
            </p>
          </div>
          {isFiltered ? (
            <span className={styles.sectionCount}>
              {filtered.length} of {tools.length} shown
            </span>
          ) : null}
        </div>

        {filtered.length > 0 ? (
          <div className={`tools-grid-polished ${styles.grid}`}>
            {filtered.map((tool) => (
                <a
                  key={tool.slug}
                  href={`/tools/${tool.slug}`}
                  className={styles.card}
                  aria-labelledby={`tool-title-${tool.slug}`}
                  aria-describedby={`tool-desc-${tool.slug}`}
                >
                  <div className={styles.cardTop}>
                    <span className={styles.iconTile}>
                      <ToolIcon slug={tool.slug} />
                    </span>
                    <span className={styles.cardStatus}>
                      <span className={styles.localBadge}>
                        <span className={styles.localDot} aria-hidden="true" />
                        Local
                      </span>
                      <ArrowRight
                        size={14}
                        strokeWidth={1.8}
                        className={styles.cardArrow}
                        aria-hidden="true"
                      />
                    </span>
                  </div>
                  <div className={styles.cardBody}>
                    <h3
                      id={`tool-title-${tool.slug}`}
                      className={styles.cardTitle}
                    >
                      {tool.title}
                    </h3>
                    <p
                      id={`tool-desc-${tool.slug}`}
                      className={styles.cardDesc}
                    >
                      {tool.description}
                    </p>
                  </div>
                </a>
            ))}
          </div>
        ) : (
          <div className={styles.emptyState}>
            <p>No tools match “{query.trim() || category}”.</p>
            <button
              type="button"
              className={styles.resetBtn}
              onClick={() => {
                setCategory("All tools");
                setQuery("");
              }}
            >
              Show all tools
            </button>
          </div>
        )}
      </section>
    </>
  );
}
