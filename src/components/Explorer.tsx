"use client";
import { useState, useEffect, useMemo } from "react";
import { ReaderVote } from "./ReaderVote";
import { Replay } from "./Replay";
import { StartAudit } from "./StartAudit";
import { calculators } from "@/lib/tools";
import {
  EPISTEMIC_LABELS,
  EVIDENCE_LABELS,
  STATUS_LABELS,
  unifiedCases,
  type CaseStatus,
  type CommunitySnapshot,
  type UnifiedCase,
} from "@/lib/ledger";
import {
  Search,
  ArrowRight,
  FlaskConical,
  ListChecks,
  Chrome,
  MessageSquare,
} from "lucide-react";
import {
  commentKinds,
  paperLink,
  type publicData,
} from "@/lib/community";
import { normalizeIdentifier } from "@/lib/proof";

function isDirectIdentifier(raw: string) {
  return /^(?:10\.\d{4,9}\/\S+|PMID:\d{5,9})$/i.test(normalizeIdentifier(raw));
}

type GroupKey =
  | "all"
  | "executable_math"
  | "data_workbook"
  | "figure_image"
  | "methods_text"
  | "stats"
  | "diagnostic"
  | "counts"
  | "ci"
  | "comments";

type StatusFilter = "all" | "open" | "verified" | "challenged" | "corrected";

function legacyMethodGroup(method: string): "stats" | "diagnostic" | "counts" | "ci" {
  if (["t", "F", "chi2", "r", "z", "eta", "fisher2x2", "oddsRatio2x2"].includes(method)) {
    return "stats";
  }
  if (["accuracyRange", "f1Bound", "ppv", "npv"].includes(method)) {
    return "diagnostic";
  }
  if (["frequency", "grim", "percent", "sum", "sum4"].includes(method)) {
    return "counts";
  }
  return "ci";
}

function matchesGroup(c: UnifiedCase, group: GroupKey): boolean {
  if (group === "all") return true;
  if (group === "comments") return false;
  if (
    group === "executable_math" ||
    group === "data_workbook" ||
    group === "figure_image" ||
    group === "methods_text"
  ) {
    return c.evidenceBlocks.some((b) => b.kind === group);
  }
  return Boolean(c.proof && legacyMethodGroup(c.proof.method) === group);
}

function matchesStatus(c: UnifiedCase, filter: StatusFilter): boolean {
  if (filter === "all") return true;
  if (filter === "corrected") {
    return c.status === "corrected" || c.status === "retracted" || c.corrected;
  }
  if (filter === "challenged") {
    return c.status === "disputed" || c.status === "overturned" || c.challenges > 0;
  }
  if (filter === "verified") {
    return c.status === "reproduced" || (c.reproductions > 0 && c.challenges === 0);
  }
  return c.status === "open";
}

function orderScore(c: UnifiedCase): number {
  if (c.origin === "community") return 100000 + (parseInt(c.slug.replace(/\D/g, ""), 10) || 0);
  if (c.pbId) return 50000 + (parseInt(c.pbId.replace(/\D/g, ""), 10) || 0);
  return c.year * 10;
}

function statusPillClass(status: CaseStatus) {
  if (status === "disputed" || status === "overturned" || status === "withdrawn") {
    return "pill pill-challenge";
  }
  if (status === "reproduced") return "pill pill-verified";
  if (status === "corrected" || status === "retracted") {
    return "pill pill-corrected";
  }
  return "pill";
}

export function Explorer({ questionCount }: { questionCount: number }) {
  const [ready, setReady] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [query, set] = useState("");
  const [group, setGroup] = useState<GroupKey>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [journalFilter, setJournalFilter] = useState("");
  const [sortBy, setSortBy] = useState<"newest" | "year" | "verified" | "open">(
    "newest",
  );
  const [showAll, setShowAll] = useState(false);
  const [snapshot, setSnapshot] = useState<CommunitySnapshot | null>(null);
  const [comments, setComments] = useState<
    ReturnType<typeof publicData>["comments"]
  >([]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      const qParam = params.get("q");
      const jParam = params.get("journal");
      const sParam = params.get("status");
      const category = params.get("group");
      const sort = params.get("sort");
      if (
        category &&
        [
          "executable_math",
          "data_workbook",
          "figure_image",
          "methods_text",
          "stats",
          "diagnostic",
          "counts",
          "ci",
          "comments",
        ].includes(category)
      ) {
        setGroup(category as GroupKey);
      }
      if (sort === "year" || sort === "verified" || sort === "open") {
        setSortBy(sort);
      }
      if (qParam) set(qParam);
      if (jParam) setJournalFilter(jParam);
      if (
        category !== "comments" &&
        (sParam === "open" ||
          sParam === "verified" ||
          sParam === "challenged" ||
          sParam === "corrected")
      ) {
        setStatusFilter(sParam);
      }
      setReady(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const url = new URL(location.href);
    const filters = {
      group: group === "all" ? "" : group,
      journal: journalFilter,
      status: statusFilter === "all" ? "" : statusFilter,
      sort: sortBy === "newest" ? "" : sortBy,
    };
    for (const [key, value] of Object.entries(filters)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    if (url.searchParams.get("q") !== query) url.searchParams.delete("q");
    if (location.href !== url.href) history.replaceState(history.state, "", url);
  }, [ready, group, journalFilter, sortBy, statusFilter, query]);

  useEffect(() => {
    void (async () => {
      try {
        const r = await fetch("/api/community");
        if (!r.ok) throw Error();
        const data = (await r.json()) as CommunitySnapshot;
        setSnapshot(data);
        setComments(data.comments || []);
      } catch {
        setUnavailable(true);
      }
    })();
  }, []);

  const allCases = useMemo(() => unifiedCases(snapshot), [snapshot]);

  const journals = useMemo(() => {
    const setJ = new Set<string>();
    for (const c of allCases) if (c.journal) setJ.add(c.journal);
    for (const c of comments) if (c.comment.meta?.journal) setJ.add(c.comment.meta.journal);
    return [...setJ].toSorted((a, b) => a.localeCompare(b));
  }, [allCases, comments]);

  const q = normalizeIdentifier(query).toLowerCase();
  const trimmed = query.trim();
  const directId = /^\d{5,9}$/.test(trimmed)
    ? "PMID:" + trimmed
    : /^\d{4}\.\d{4,5}(?:v\d+)?$/i.test(trimmed)
      ? normalizeIdentifier("arXiv:" + trimmed)
      : isDirectIdentifier(query)
        ? normalizeIdentifier(query)
        : "";

  const matchingCases = useMemo(() => {
    if (group === "comments") return [];
    const list = allCases.filter((c) => {
      if (!matchesGroup(c, group)) return false;
      if (journalFilter && c.journal !== journalFilter) return false;
      if (!matchesStatus(c, statusFilter)) return false;
      if (!q) return true;
      return [
        c.caseId,
        c.slug,
        c.pbId || "",
        c.title,
        c.journal,
        c.doi,
        c.pmid ? "PMID:" + c.pmid : "",
        c.pmcid || "",
        c.category || "",
        c.paperTitle,
        c.location,
        c.excerpt,
        c.question,
        c.summary,
        c.handle || "",
        c.credit ? "Bunsen" : "",
        c.year,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
    return list.toSorted((a, b) => {
      if (sortBy === "year") return b.year - a.year || orderScore(b) - orderScore(a);
      if (sortBy === "verified") {
        return b.reproductions - a.reproductions || orderScore(b) - orderScore(a);
      }
      if (sortBy === "open") {
        return (
          Number(a.status !== "open") - Number(b.status !== "open") ||
          a.reproductions + a.challenges - (b.reproductions + b.challenges) ||
          orderScore(b) - orderScore(a)
        );
      }
      return orderScore(b) - orderScore(a);
    });
  }, [allCases, group, journalFilter, statusFilter, q, sortBy]);

  const matchingComments = useMemo(() => {
    if (group !== "all" && group !== "comments") return [];
    if (statusFilter !== "all") return [];
    return comments.filter(({ comment, handle, number }) => {
      if (journalFilter && (comment.meta?.journal || "") !== journalFilter) {
        return false;
      }
      if (!q) return true;
      return [
        comment.doi,
        comment.meta?.paperTitle || "",
        comment.meta?.journal || "",
        comment.location,
        comment.excerpt,
        comment.body,
        commentKinds[comment.kind] || "",
        handle,
        "D-" + number,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [comments, group, journalFilter, statusFilter, q]);

  const hasFilters = Boolean(
    q || journalFilter || statusFilter !== "all" || group !== "all",
  );
  const visibleCases =
    showAll || hasFilters ? matchingCases : matchingCases.slice(0, 36);
  const totalMatches = matchingCases.length + matchingComments.length;

  return (
    <>
      <StartAudit />
      <section className="workflow-band" aria-label="How researchers use PubBug">
        <div className="workflow-band-grid">
          <article className="card workflow-card">
            <span className="pill">Authors &amp; reviewers · Private</span>
            <h3>Catch errors before submission</h3>
            <p>
              Drop a manuscript PDF, Excel source file, figure, or Zotero <code>.bib</code>. Flag broken percentages, impossible p-values, copied columns, and code leakage privately on your device.
            </p>
            <div className="workflow-card-links">
              <a href="/notebook">Private manuscript check →</a>
              <a href="/studio?mode=presubmit">Audit Studio →</a>
            </div>
          </article>
          <article className="card workflow-card">
            <span className="pill pill-verified">Readers &amp; experts · Open</span>
            <h3>Verify or overturn a reported bug</h3>
            <p>
              Inspect {allCases.length} flagged papers across Nature, Science, and other journals. Re-run the exact calculation, or post the benign explanation that clears it.
            </p>
            <div className="workflow-card-links">
              <a href="/checks">Browse open bugs →</a>
              <a href="/start">2-minute guided check →</a>
            </div>
          </article>
          <article className="card workflow-card">
            <span className="pill">AI workflows · MCP &amp; CLI</span>
            <h3>Verify papers before your AI cites them</h3>
            <p>
              Connect Claude Code, Codex, Cursor, Gemini, or Antigravity to PubBug via MCP so agents look up DOIs, check source files, and filter out false positives.
            </p>
            <div className="workflow-card-links">
              <a href="/agents">Connect via MCP →</a>
              <a href="/api/cases">Open data JSON →</a>
            </div>
          </article>
        </div>
      </section>
      <section id="findings" className="public-search">
        <h2>Open bugs in published papers</h2>
        <p>
          Every report links to the exact table, figure, or source file so anyone can re-run the check. New reports publish immediately as <b>Needs check</b> and advance through independent verification or challenge.
        </p>
        <div className="search">
          <Search size={18} />
          <input
            type="search"
            aria-label="Search public findings"
            placeholder="Search by paper, journal, DOI, bug ID, or keyword"
            value={query}
            onChange={(e) => set(e.target.value)}
          />
        </div>
        {directId && (
          <a href={paperLink(directId)}>
            Read the dossier &amp; discussion for {directId} →
          </a>
        )}
        <div className="actions">
          <a href="/checks">Browse {questionCount} open bugs →</a>
          <a href="/contribute">Report a bug</a>
          <a href="/start">Try a guided check</a>
        </div>
      </section>
      <div className="grid">
        <section aria-label="Search results">
          {unavailable && (
            <p role="status" className="notice">
              Showing the synced ledger. Live community counts could not be
              loaded. <a href="/">Retry</a>
            </p>
          )}
          <div className="filter-bar">
            <div className="filter-pills" role="group" aria-label="Category filter">
              {(
                [
                  ["all", `All bugs (${allCases.length})`],
                  ["executable_math", "Math & stats"],
                  ["data_workbook", "Source data"],
                  ["figure_image", "Figures"],
                  ["methods_text", "Methods & text"],
                  ["comments", `Discussions (${comments.length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={group === key}
                  className={group === key ? "pill-btn active" : "pill-btn"}
                  onClick={() => {
                    setGroup(key);
                    if (key === "comments") setStatusFilter("all");
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="filter-selects">
              <select
                aria-label="Filter by journal"
                value={journalFilter}
                onChange={(e) => setJournalFilter(e.target.value)}
              >
                <option value="">All journals ({journals.length})</option>
                {journals.map((j) => (
                  <option key={j} value={j}>
                    {j}
                  </option>
                ))}
              </select>
              <select
                disabled={group === "comments"}
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as StatusFilter)
                }
              >
                <option value="all">All statuses</option>
                <option value="open">Open · Needs check</option>
                <option value="verified">Reproduced</option>
                <option value="challenged">Disputed</option>
                <option value="corrected">Corrected / retracted</option>
              </select>
              <select
                disabled={group === "comments"}
                aria-label="Sort findings"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(
                    e.target.value as "newest" | "year" | "verified" | "open",
                  )
                }
              >
                <option value="newest">Featured first</option>
                <option value="open">Needs check first</option>
                <option value="verified">Most reproduced</option>
                <option value="year">Publication year</option>
              </select>
            </div>
          </div>

          <div className="results-head">
            <h2>
              {hasFilters
                ? `${totalMatches} matching ${totalMatches === 1 ? "bug" : "bugs"}`
                : `Reported bugs (${allCases.length})`}
            </h2>
            {hasFilters && (
              <button
                type="button"
                className="run"
                onClick={() => {
                  set("");
                  setSortBy("newest");
                  setGroup("all");
                  setStatusFilter("all");
                  setJournalFilter("");
                }}
              >
                Clear filters
              </button>
            )}
          </div>

          {visibleCases.map((c) => {
            const isCommunityProof =
              c.origin === "community" && c.slug.startsWith("C-");
            return (
              <article key={c.caseId + "-" + c.slug} className="card finding-card">
                <div className="meta">
                  <span className={statusPillClass(c.status)}>
                    {STATUS_LABELS[c.status]}
                  </span>
                  <span className="pill">
                    {c.category ||
                      EVIDENCE_LABELS[c.evidenceBlocks[0]?.kind || "methods_text"]}
                  </span>
                  <span>{c.pbId || c.caseId}</span>
                  <span>·</span>
                  <button
                    type="button"
                    className="journal-link"
                    onClick={() => setJournalFilter(c.journal)}
                  >
                    {c.journal}
                    {c.year > 0 ? ` · ${c.year}` : ""}
                  </button>
                  {c.origin === "community" && (
                    c.handle ? (
                      <a href={"/people/" + c.handle}>@{c.handle}</a>
                    ) : (
                      <span>Anonymous</span>
                    )
                  )}
                  {c.credit && (
                    <a href={c.credit} target="_blank" rel="noreferrer">
                      Bunsen ↗
                    </a>
                  )}
                  {c.reproductions > 0 && (
                    <b className="pill pill-verified">
                      {c.reproductions} reproduced
                    </b>
                  )}
                  {c.challenges > 0 && (
                    <b className="pill pill-challenge">
                      {c.challenges} challenged
                    </b>
                  )}
                  {c.commentCount > 0 && (
                    <a
                      className="pill"
                      href={paperLink(c.doi) + "#discussion"}
                    >
                      {c.commentCount} note{c.commentCount === 1 ? "" : "s"}
                    </a>
                  )}
                </div>
                <h3>
                  <a href={c.canonicalPath}>{c.title}</a>
                </h3>
                <p className="paper-ref">
                  <a href={paperLink(c.doi)}>{c.paperTitle}</a>
                </p>
                <a className="prompt" href={c.canonicalPath + "#verify"}>
                  {c.question}
                </a>
                <small>
                  {c.location} · {EPISTEMIC_LABELS[c.epistemicClass]}
                </small>
                <div className="actions">
                  {isCommunityProof && (
                    <>
                      <ReaderVote
                        number={Number(c.slug.slice(2))}
                        score={c.score}
                      />
                      <a href={"/records/" + c.slug.slice(2) + "#discussion"}>
                        Comments
                      </a>
                    </>
                  )}
                  {c.proof && <Replay proof={c.proof} />}
                  <a href={c.canonicalPath}>
                    Verify / challenge <ArrowRight size={14} />
                  </a>
                  <a href={paperLink(c.doi)}>Paper dossier</a>
                </div>
              </article>
            );
          })}

          {!showAll && !hasFilters && matchingCases.length > visibleCases.length && (
            <div className="actions" style={{ marginBottom: 20 }}>
              <button
                type="button"
                className="run"
                onClick={() => setShowAll(true)}
              >
                Show all {matchingCases.length} reported bugs
              </button>
            </div>
          )}

          {matchingComments.map(({ number, comment, handle, created, score }) => {
            const isAuthor =
              comment.kind === "author-response" || comment.authorDeclared;
            return (
              <article
                key={"d-" + number}
                className={
                  isAuthor
                    ? "card finding-card author-card"
                    : "card finding-card"
                }
              >
                <div className="meta">
                  <span className={isAuthor ? "pill pill-author" : "pill"}>
                    {commentKinds[comment.kind] || "Comment"}
                  </span>
                  <span>D-{number}</span>
                  {handle ? (
                    <a href={"/people/" + handle}>@{handle}</a>
                  ) : (
                    "Anonymous"
                  )}
                  <span>{new Date(created).toISOString().slice(0, 10)}</span>
                </div>
                <h3>
                  <a href={paperLink(comment.doi) + "#comment-" + number}>
                    {comment.meta?.paperTitle || comment.doi}
                  </a>
                </h3>
                <p>
                  <b>{comment.location}</b> · {comment.body.slice(0, 220)}
                  {comment.body.length > 220 ? "…" : ""}
                </p>
                <div className="actions">
                  <ReaderVote number={number} score={score} />
                  <a href={paperLink(comment.doi) + "#comment-" + number}>
                    Read discussion →
                  </a>
                </div>
              </article>
            );
          })}

          {!matchingCases.length && !matchingComments.length && (
            <div className="card">
              <p>
                No existing record matches those filters.
                {directId && (
                  <>
                    {" "}
                    You can{" "}
                    <a
                      href={
                        "/studio?q=" + encodeURIComponent(directId) + "#load"
                      }
                    >
                      load this paper in Studio
                    </a>{" "}
                    or <a href={paperLink(directId)}>start a discussion</a>.
                  </>
                )}
              </p>
            </div>
          )}
        </section>

        <aside>
          <h2>
            <a href="/tools">All tools →</a>
          </h2>
          <a href="/supplements">
            <FlaskConical size={17} /> Check source spreadsheets (.xlsx / .csv)
            <small>
              Spot cloned columns, shifted curves, live RAND() formulas, and
              PRNG seeds locally. Nothing leaves your browser.
            </small>
          </a>
          <a href="/screen">
            <ListChecks size={17} /> Screen a reference list
            <small>
              Upload BibTeX or RIS from Zotero, or paste up to 100 DOIs to flag
              known bugs and retractions before you cite.
            </small>
          </a>
          <a href="/contribute">
            <MessageSquare size={17} /> Report a bug or note
            <small>
              Submit a reproducible calculation or add figure, methods, data, or
              author notes to any DOI. Publishes immediately.
            </small>
          </a>
          <a href="/review">
            <FlaskConical size={17} /> Peer verification desk
            <small>
              Check open community reports, confirm reproducible bugs, or clear
              unsupported claims.
            </small>
          </a>
          <a href="/extension">
            <Chrome size={17} /> Browser extension
            <small>
              See paper bugs inline on PubMed, Google Scholar, Europe PMC,
              arXiv, and 35+ journal sites. Matching runs locally.
            </small>
          </a>
          <div className="tool-links">
            <strong>Calculators</strong>
            {calculators.map((c) => (
              <a key={c.slug} href={"/tools/" + c.slug}>
                {c.label}
              </a>
            ))}
          </div>

          <div className="aside-note">
            <b>Open source, open to challenge</b>
            <p>
              A documented benign explanation is as valuable as a confirmed bug.
              Inspect the <a href="https://github.com/dnncha/pubbug">code</a>,
              pull the <a href="/api/cases">open bug JSON</a>, or read primary
              audits on{" "}
              <a href="https://bunsen.science/audits/">Bunsen</a>.
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}
