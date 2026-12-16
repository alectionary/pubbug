"use client";
import { useState, useEffect, useMemo } from "react";
import { ReaderVote } from "./ReaderVote";
import { Replay } from "./Replay";
import { StartAudit } from "./StartAudit";
import { calculators } from "@/lib/tools";
import { items } from "@/lib/registry";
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
import {
  methods,
  normalizeIdentifier,
} from "@/lib/proof";

function isDirectIdentifier(raw: string) {
  return /^(?:10\.\d{4,9}\/\S+|PMID:\d{5,9})$/i.test(normalizeIdentifier(raw));
}

type GroupKey = "all" | "stats" | "diagnostic" | "counts" | "ci" | "comments";

function methodGroup(method: string): Exclude<GroupKey, "all" | "comments"> {
  if (["t", "F", "chi2", "r", "z", "eta", "fisher2x2", "oddsRatio2x2"].includes(method))
    return "stats";
  if (["accuracyRange", "f1Bound", "ppv", "npv"].includes(method))
    return "diagnostic";
  if (["frequency", "grim", "percent", "sum", "sum4"].includes(method))
    return "counts";
  return "ci";
}

type StatusFilter = "all" | "open" | "verified" | "challenged" | "corrected";

function isStatusOpen(
  id: string,
  corrected: boolean,
  verifiedCounts: Map<string, number>,
  challengedIds: Set<string>,
) {
  return !verifiedCounts.has(id) && !challengedIds.has(id) && !corrected;
}

function checkStatusMatch(
  id: string,
  corrected: boolean,
  statusFilter: StatusFilter,
  challengedIds: Set<string>,
  verifiedCounts: Map<string, number>,
) {
  if (statusFilter === "all") return true;
  const isChallenged = challengedIds.has(id);
  const vCount = verifiedCounts.get(id) || 0;
  if (statusFilter === "corrected") return corrected;
  if (statusFilter === "challenged") return isChallenged;
  if (statusFilter === "verified") return vCount > 0 && !isChallenged;
  if (statusFilter === "open") return vCount === 0 && !isChallenged && !corrected;
  return true;
}

function orderNum(id: string) {
  return parseInt(id.replace(/\D/g, ""), 10) || 0;
}

export function Explorer({ questionCount }: { questionCount: number }) {
  const [ready, setReady] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [query, set] = useState("");
  const [group, setGroup] = useState<GroupKey>("all");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "open" | "verified" | "challenged" | "corrected"
  >("all");
  const [journalFilter, setJournalFilter] = useState("");
  const [sortBy, setSortBy] = useState<"newest" | "year" | "verified" | "open">(
    "newest",
  );
  const [reports, show] = useState<ReturnType<typeof publicData>["queue"]>([]);
  const [reviews, setReviews] = useState<
    ReturnType<typeof publicData>["reviews"]
  >([]);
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
      if (category && ["stats", "diagnostic", "counts", "ci", "comments"].includes(category)) setGroup(category as GroupKey);
      if (sort === "year" || sort === "verified" || sort === "open") setSortBy(sort);
      if (qParam) set(qParam);
      if (jParam) setJournalFilter(jParam);
      if (category !== "comments" && (
        sParam === "open" ||
        sParam === "verified" ||
        sParam === "challenged" ||
        sParam === "corrected"
      ))
        setStatusFilter(sParam);
      setReady(true);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const url = new URL(location.href);
    const filters = { group: group === "all" ? "" : group, journal: journalFilter,
      status: statusFilter === "all" ? "" : statusFilter, sort: sortBy === "newest" ? "" : sortBy };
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
        const data = await r.json();
        show(data.queue || []);
        setReviews(data.reviews || []);
        setComments(data.comments || []);
      } catch {
        setUnavailable(true);
      }
    })();
  }, []);

  const challengedIds = useMemo(
    () =>
      new Set(
        reviews.filter((r) => r.action === "Challenge").map((r) => r.finding),
      ),
    [reviews],
  );

  const verifiedCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of reviews) {
      if (r.action === "Verify")
        map.set(r.finding, 1 + (map.get(r.finding) || 0));
    }
    return map;
  }, [reviews]);

  const commentsByDoi = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of comments) {
      const k = normalizeIdentifier(c.comment.doi).toLowerCase();
      map.set(k, 1 + (map.get(k) || 0));
    }
    return map;
  }, [comments]);

  const journals = useMemo(() => {
    const setJ = new Set<string>();
    for (const c of items) if (c.journal) setJ.add(c.journal);
    for (const r of reports) if (r.draft.meta?.journal) setJ.add(r.draft.meta.journal);
    for (const c of comments) if (c.comment.meta?.journal) setJ.add(c.comment.meta.journal);
    return [...setJ].toSorted((a, b) => a.localeCompare(b));
  }, [reports, comments]);

  const q = normalizeIdentifier(query).toLowerCase();
  const trimmed = query.trim();
  const directId = /^\d{5,9}$/.test(trimmed) ? "PMID:" + trimmed :
    /^\d{4}\.\d{4,5}(?:v\d+)?$/i.test(trimmed) ? normalizeIdentifier("arXiv:" + trimmed) :
    isDirectIdentifier(query) ? normalizeIdentifier(query) : "";

  const results = useMemo(() => {
    if (group === "comments") return [];
    const list = items.filter((c) => {
      if (group !== "all" && methodGroup(c.proof.method) !== group) return false;
      if (journalFilter && c.journal !== journalFilter) return false;
      if (!checkStatusMatch(c.id, c.corrected, statusFilter, challengedIds, verifiedCounts)) return false;
      if (!q) return true;
      return [
        c.title,
        c.journal,
        c.doi,
        c.pmid ? "PMID:" + c.pmid : "",
        c.pmcid || "",
        c.id,
        c.category,
        c.paperTitle,
        c.location,
        c.excerpt,
        c.question,
        c.credit ? "Bunsen" : "",
        c.year,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
    return list.toSorted((a, b) => {
      if (sortBy === "year") return b.year - a.year || orderNum(b.id) - orderNum(a.id);
      if (sortBy === "verified")
        return (
          (verifiedCounts.get(b.id) || 0) - (verifiedCounts.get(a.id) || 0) ||
          orderNum(b.id) - orderNum(a.id)
        );
      if (sortBy === "open")
        return (
          Number(!isStatusOpen(a.id, a.corrected, verifiedCounts, challengedIds)) - Number(!isStatusOpen(b.id, b.corrected, verifiedCounts, challengedIds)) ||
          (verifiedCounts.get(a.id) || 0) - (verifiedCounts.get(b.id) || 0) ||
          orderNum(b.id) - orderNum(a.id)
        );
      return orderNum(b.id) - orderNum(a.id);
    });
  }, [group, journalFilter, statusFilter, q, sortBy, challengedIds, verifiedCounts]);

  const matchingReports = useMemo(() => {
    if (group === "comments") return [];
    return reports.filter(({ draft, handle, number }) => {
      const id = "C-" + number;
      if (group !== "all" && methodGroup(draft.proof.method) !== group)
        return false;
      if (journalFilter && (draft.meta?.journal || "") !== journalFilter)
        return false;
      if (!checkStatusMatch(id, false, statusFilter, challengedIds, verifiedCounts)) return false;
      if (!q) return true;
      return [
        draft.doi,
        draft.meta?.paperTitle || "",
        draft.meta?.journal || "",
        draft.location,
        draft.excerpt,
        handle,
        id,
        methods[draft.proof.method][0],
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [reports, group, journalFilter, statusFilter, q, challengedIds, verifiedCounts]);

  const matchingComments = useMemo(() => {
    if (group !== "all" && group !== "comments") return [];
    if (statusFilter !== "all") return [];
    return comments.filter(({ comment, handle, number }) => {
      if (journalFilter && (comment.meta?.journal || "") !== journalFilter)
        return false;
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

  const totalMatches =
    results.length + matchingReports.length + matchingComments.length;

  return (
    <>
      <StartAudit />
      <section className="workflow-band" aria-label="How scientists use PubBug">
        <div className="workflow-band-grid">
          <article className="card workflow-card">
            <span className="pill pill-verified">Private · Local</span>
            <h3>Pre-submission check</h3>
            <p>
              Drop your draft PDF or LaTeX, Excel Source Data, figures, code, and Zotero <code>.bib</code> together. Catch typos and export a verification receipt before submission.
            </p>
            <a href="/studio?mode=presubmit">Open pre-submission mode →</a>
          </article>
          <article className="card workflow-card">
            <span className="pill">Private · Local</span>
            <h3>Peer review co-pilot</h3>
            <p>
              Recalculate printed statistics, inspect supplementary spreadsheets and ML repos, test benign explanations first, and export neutral referee notes.
            </p>
            <a href="/studio?mode=peer-review">Open peer review mode →</a>
          </article>
          <article className="card workflow-card">
            <span className="pill">Mac · Win · CLI · MCP</span>
            <h3>Desktop app &amp; agents</h3>
            <p>
              Run with your own Codex, Claude Code, Gemini CLI, OpenCode, Antigravity, or API key — or connect PubBug directly to T3 Code and CI via MCP and CLI.
            </p>
            <div className="workflow-card-links">
              <a href="/companion">Desktop app →</a>
              <a href="/agents">MCP &amp; CLI →</a>
            </div>
          </article>
        </div>
      </section>
      <section id="findings" className="public-search">
        <h2>Public findings and discussions</h2>
        <p>See what other readers have reported. Check their evidence or offer another explanation.</p>
        <div className="search">
          <Search size={18} />
          <input type="search" aria-label="Search public findings" placeholder="Search by paper, DOI or keyword"
            value={query} onChange={e => set(e.target.value)} />
        </div>
        {directId && <a href={paperLink(directId)}>Read the discussion for {directId} →</a>}
        <div className="actions">
          <a href="/checks">Browse {questionCount} open questions →</a>
          <a href="/start">Start a guided audit</a>
        </div>
      </section>
      <div className="grid">
        <section aria-label="Search results">
          {unavailable && <p role="status" className="notice">Showing the curated index. Community reports and review counts could not be loaded. <a href="/">Retry</a></p>}
          <div className="filter-bar">
            <div className="filter-pills" role="group" aria-label="Category filter">
              {(
                [
                  ["all", "All"],
                  ["stats", "Statistics & 2×2"],
                  ["diagnostic", "Diagnostic & ML"],
                  ["counts", "Counts & %"],
                  ["ci", "CIs & arithmetic"],
                  ["comments", `Discussions (${comments.length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={group === key}
                  className={group === key ? "pill-btn active" : "pill-btn"}
                  onClick={() => {setGroup(key); if (key === "comments") setStatusFilter("all");}}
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
                  setStatusFilter(
                    e.target.value as
                      | "all"
                      | "open"
                      | "verified"
                      | "challenged"
                      | "corrected",
                  )
                }
              >
                <option value="all">All statuses</option>
                <option value="open">Awaiting verification</option>
                <option value="verified">Verified</option>
                <option value="challenged">Challenged</option>
                <option value="corrected">Corrected</option>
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
                <option value="newest">Newest added</option>
                <option value="year">Publication year</option>
                <option value="verified">Most verified</option>
                <option value="open">Needs review first</option>
              </select>
            </div>
          </div>

          <div className="results-head">
            <h2>
              {q || journalFilter || statusFilter !== "all" || group !== "all"
                ? `${totalMatches} matching ${totalMatches === 1 ? "record" : "records"}`
                : "Reproducible findings"}
            </h2>
            {(q || journalFilter || statusFilter !== "all" || group !== "all") && (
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

          {results.map((c) => {
            const commentCount =
              commentsByDoi.get(normalizeIdentifier(c.doi).toLowerCase()) || 0;
            return (
              <article key={c.id} className="card finding-card">
                <div className="meta">
                  <span className="pill">{c.category}</span>
                  <span>{c.id}</span>
                  <span>·</span>
                  <button
                    type="button"
                    className="journal-link"
                    onClick={() => setJournalFilter(c.journal)}
                  >
                    {c.journal} · {c.year}
                  </button>
                  {c.credit && (
                    <a href={c.credit} target="_blank" rel="noreferrer">
                      Bunsen ↗
                    </a>
                  )}
                  {c.corrected && (
                    <b className="pill pill-corrected">Corrected</b>
                  )}
                  {challengedIds.has(c.id) && (
                    <b className="pill pill-challenge">Challenged</b>
                  )}
                  {!challengedIds.has(c.id) && verifiedCounts.get(c.id) && (
                    <b className="pill pill-verified">
                      {verifiedCounts.get(c.id)} verified
                    </b>
                  )}
                  {commentCount > 0 && (
                    <a
                      className="pill"
                      href={paperLink(c.doi) + "#discussion"}
                    >
                      {commentCount} comment{commentCount === 1 ? "" : "s"}
                    </a>
                  )}
                </div>
                <h3>
                  <a href={"/pcve/" + c.id}>{c.title}</a>
                </h3>
                <p className="paper-ref">
                  <a href={paperLink(c.doi)}>{c.paperTitle}</a>
                </p>
                <a className="prompt" href={"/pcve/" + c.id + "#review"}>
                  {c.question}
                </a>
                <small>{c.location}</small>
                <div className="actions">
                  <Replay proof={c.proof} />
                  <a href={"/pcve/" + c.id}>
                    Verify / challenge <ArrowRight size={14} />
                  </a>
                  <a href={paperLink(c.doi)}>Paper dossier</a>
                </div>
              </article>
            );
          })}

          {matchingReports.map(({ number, draft, handle, score }) => {
            const id = "C-" + number;
            return (
              <article key={number} className="card finding-card">
                <div className="meta">
                  <span className="pill">Community</span>
                  <span>{id}</span>
                  {handle ? <a href={"/people/" + handle}>@{handle}</a> : "Anonymous"}
                  {draft.meta?.journal && (
                    <span>
                      {draft.meta.journal}
                      {draft.meta.year ? " · " + draft.meta.year : ""}
                    </span>
                  )}
                  {challengedIds.has(id) && (
                    <b className="pill pill-challenge">Challenged</b>
                  )}
                  {!challengedIds.has(id) && verifiedCounts.get(id) && (
                    <b className="pill pill-verified">
                      {verifiedCounts.get(id)} verified
                    </b>
                  )}
                </div>
                <h3>
                  <a href={"/pcve/" + id}>
                    {methods[draft.proof.method][0]} ·{" "}
                    {draft.meta?.paperTitle || draft.doi}
                  </a>
                </h3>
                <p>
                  {draft.location} · {draft.excerpt}
                </p>
                <div className="actions">
                  <ReaderVote number={number} score={score}/>
                  <a href={"/records/"+number+"#discussion"}>Comments</a>
                  <Replay proof={draft.proof} />
                  <a href={"/pcve/" + id}>Verify or challenge →</a>
                  <a href={paperLink(draft.doi)}>Paper dossier</a>
                </div>
              </article>
            );
          })}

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
                  {handle ? <a href={"/people/" + handle}>@{handle}</a> : "Anonymous"}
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
                  <ReaderVote number={number} score={score}/>
                  <a href={paperLink(comment.doi) + "#comment-" + number}>
                    Read discussion →
                  </a>
                </div>
              </article>
            );
          })}

          {!results.length &&
            !matchingReports.length &&
            !matchingComments.length && (
              <div className="card">
                <p>
                  No existing record matches those filters.
                  {directId && (
                    <>
                      {" "}
                      You can{" "}
                      <a href={"/studio?q=" + encodeURIComponent(directId) + "#load"}>
                        load this paper in Studio
                      </a>
                      {" "}or{" "}
                      <a href={paperLink(directId)}>start a discussion</a>
                      .
                    </>
                  )}
                </p>
              </div>
            )}
        </section>

        <aside>
          <h2><a href="/tools">All tools →</a></h2>
          <a href="/supplements">
            <FlaskConical size={17} /> Screen source data (.xlsx / .csv)
            <small>
              Drop a supplement locally to check for NumPy/Python PRNG seeds,
              cloned or shifted columns, and live RAND() formulas. Nothing
              leaves your browser.
            </small>
          </a>
          <a href="/screen">
            <ListChecks size={17} /> Screen a reference list
            <small>
              Upload BibTeX or RIS from Zotero, or paste up to 100 DOIs for
              findings and retraction checks.
            </small>
          </a>
          <a href="/contribute">
            <MessageSquare size={17} /> Report a proof or comment
            <small>
              Submit a source-linked calculation or open any DOI for figure,
              methods, data, or author notes.
            </small>
          </a>
          <a href="/community">
            <FlaskConical size={17} /> Verify or challenge
            <small>
              Independently check open findings, cite a correction or
              moderate new submissions.
            </small>
          </a>
          <a href="/extension">
            <Chrome size={17} /> Browser extension
            <small>
              Surface findings inline on Google Scholar, PubMed, Europe PMC,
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
            <p>Inspect the <a href="https://github.com/dnncha/pubbug">code</a>, download the <a href="/api/dataset">calculations</a> or check the original evidence in <a href="https://bunsen.science/audits/">Bunsen’s audits</a>.</p>
          </div>
        </aside>
      </div>
    </>
  );
}
