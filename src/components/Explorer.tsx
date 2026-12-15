"use client";
import { useState, useEffect, useMemo } from "react";
import questions from "../../data/checks.json";
import { Example } from "./Example";
import { calculators } from "@/lib/tools";
import { items } from "@/lib/registry";
import {
  Search,
  ArrowRight,
  Play,
  FileText,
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
  calculate,
  methods,
  normalizeIdentifier,
  type Proof,
} from "@/lib/proof";

export function Replay({
  proof,
  defaultOpen = false,
}: {
  proof: Proof;
  defaultOpen?: boolean;
}) {
  const [run, setRun] = useState<ReturnType<typeof calculate> | undefined>(() =>
    defaultOpen ? calculate(proof) : undefined,
  );
  const state = run
    ? run.inconclusive
      ? "inconclusive"
      : run.mismatch
        ? "mismatch"
        : "consistent"
    : undefined;
  return (
    <div className="replay-wrap">
      <button
        type="button"
        className="run"
        onClick={() => setRun(run ? undefined : calculate(proof))}
      >
        <Play size={14} fill="currentColor" />
        {run ? "Hide proof" : "Run proof"}
      </button>
      {run && (
        <div className="output" data-state={state} role="status">
          <b>
            {run.inconclusive
              ? "Inconclusive"
              : run.mismatch
                ? "Discrepancy reproduced"
                : "Consistent"}
          </b>
          <code>{run.formula}</code>Reported {proof.operator} {proof.reported} ·
          Computed <strong>{run.result}</strong>
          <small>
            Recalculated on this device. Check the source and assumptions
            separately.
          </small>
        </div>
      )}
    </div>
  );
}

function isDirectIdentifier(raw: string) {
  const t = raw.trim();
  if (!t) return false;
  if (/^10\.\d{4,9}\//i.test(normalizeIdentifier(t))) return true;
  if (/^(?:pmid[:\s]*|https?:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/)?\d{5,9}\/?$/i.test(t))
    return true;
  if (/^(?:arxiv:|https?:\/\/arxiv\.org\/)?\d{4}\.\d{4,5}/i.test(t)) return true;
  return false;
}

function looksLikePaperCheck(raw: string) {
  const t = raw.trim();
  if (!t) return true;
  if (isDirectIdentifier(t)) return true;
  if (t.length >= 24 || /[=%<>()]/.test(t)) return true;
  return false;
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

export function Explorer() {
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
    const params = new URLSearchParams(window.location.search);
    const qParam = params.get("q");
    const jParam = params.get("journal");
    const sParam = params.get("status");
    if (qParam) set(qParam);
    if (jParam) setJournalFilter(jParam);
    if (
      sParam === "open" ||
      sParam === "verified" ||
      sParam === "challenged" ||
      sParam === "corrected"
    )
      setStatusFilter(sParam);
  }, []);

  useEffect(() => {
    fetch("/api/community")
      .then((r) => r.json())
      .then((data) => {
        show(data.queue || []);
        setReviews(data.reviews || []);
        setComments(data.comments || []);
      })
      .catch(() => {});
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
    return [...setJ].sort((a, b) => a.localeCompare(b));
  }, [reports]);

  const uniquePaperCount = useMemo(() => {
    const dois = new Set<string>();
    for (const c of items) dois.add(c.doi.toLowerCase());
    for (const r of reports) dois.add(normalizeIdentifier(r.draft.doi).toLowerCase());
    for (const cm of comments) dois.add(normalizeIdentifier(cm.comment.doi).toLowerCase());
    return dois.size;
  }, [reports, comments]);

  const q = normalizeIdentifier(query).toLowerCase();
  const directId = isDirectIdentifier(query) ? normalizeIdentifier(query) : "";

  const matchesStatus = (id: string, corrected: boolean) => {
    if (statusFilter === "all") return true;
    const isChallenged = challengedIds.has(id);
    const vCount = verifiedCounts.get(id) || 0;
    if (statusFilter === "corrected") return corrected;
    if (statusFilter === "challenged") return isChallenged;
    if (statusFilter === "verified") return vCount > 0 && !isChallenged;
    if (statusFilter === "open") return vCount === 0 && !isChallenged && !corrected;
    return true;
  };

  const results = useMemo(() => {
    if (group === "comments") return [];
    const list = items.filter((c) => {
      if (group !== "all" && methodGroup(c.proof.method) !== group) return false;
      if (journalFilter && c.journal !== journalFilter) return false;
      if (!matchesStatus(c.id, c.corrected)) return false;
      if (!q) return true;
      return [
        c.title,
        c.journal,
        c.doi,
        c.pmid || "",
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
    const orderNum = (id: string) => parseInt(id.replace(/\D/g, ""), 10) || 0;
    return [...list].sort((a, b) => {
      if (sortBy === "year") return b.year - a.year || orderNum(b.id) - orderNum(a.id);
      if (sortBy === "verified")
        return (
          (verifiedCounts.get(b.id) || 0) - (verifiedCounts.get(a.id) || 0) ||
          orderNum(b.id) - orderNum(a.id)
        );
      if (sortBy === "open")
        return (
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
      if (!matchesStatus(id, false)) return false;
      if (!q) return true;
      return [
        draft.doi,
        draft.meta?.paperTitle || "",
        draft.meta?.journal || "",
        draft.location,
        draft.excerpt,
        handle,
        id,
        methods[draft.proof.method as keyof typeof methods][0],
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
      <section className="intro">
        <div className="opening">
        <div>
        <a className="sibling" href="https://bunsen.science/">A sister project of Bunsen ↗</a>
        <h1>Verify bugs in <span>published science.</span></h1>
        <p>Automated scans now flag hundreds of suspect papers a week. Replay published math in 30 seconds, screen source spreadsheets locally for PRNG seeds or cloned curves, or run cited checks with Claude Code and Codex.</p>
        <form
          action="/audit"
          className="search"
          onSubmit={(e) => {
            if (!looksLikePaperCheck(query) && totalMatches > 0) {
              e.preventDefault();
              document
                .querySelector("#findings")
                ?.scrollIntoView({ behavior: "smooth" });
            }
          }}
        >
          <Search size={20} />
          <input
            aria-label="Search papers or paste DOI"
            name="q"
            placeholder="DOI, PMID, arXiv ID or keyword"
            value={query}
            onChange={(e) => set(e.target.value)}
          />
          <button>
            {query.trim() && !looksLikePaperCheck(query) && totalMatches > 0
              ? `Show ${totalMatches} match${totalMatches === 1 ? "" : "es"}`
              : "Check paper"}{" "}
            <ArrowRight size={16} />
          </button>
        </form>

        {directId && (
          <div className="direct-actions">
            <span>
              Identifier detected: <code>{directId}</code>
            </span>
            <a className="cta" href={paperLink(directId)}>
              <FileText size={15} /> Open paper dossier &amp; comments
            </a>
            <a className="run" href={"/audit?q=" + encodeURIComponent(directId)}>
              <FlaskConical size={15} /> Run automated forensics
            </a>
            <a className="run" href={"/studio?q=" + encodeURIComponent(directId)}>Open in Agent Studio →</a>
          </div>
        )}

        <div className="actions">
          <a className="cta" href="/lab">Open Forensic Lab →</a>
          <a className="run" href="/challenge">100-check challenge →</a>
          <a className="run" href="/api/next?studio=1">Take an unanswered check →</a>
          <a className="run" href="/supplements">Screen a spreadsheet →</a>
          <a className="run" href="/checks">Pick a check →</a>
          <a className="run" href="/studio">Audit with Codex or Claude</a>
        </div>
        </div>
        <Example/>
        </div>
        <div className="stats-strip">
          <div className="stat-box">
            <strong>{items.length + reports.length}</strong>
            <span>Executable proofs</span>
          </div>
          <div className="stat-box">
            <strong>{uniquePaperCount}</strong>
            <span>Papers in the index</span>
          </div>
          <div className="stat-box">
            <strong>{journals.length}</strong>
            <span>Journals</span>
          </div>
          <div className="stat-box">
            <strong>{questions.length}</strong>
            <span><a href="/checks">Research questions</a></span>
          </div>
        </div>
      </section>

      <div className="grid">
        <section id="findings">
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
                  onClick={() => setGroup(key)}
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

          {matchingReports.map(({ number, draft, handle }) => {
            const id = "C-" + number;
            return (
              <article key={number} className="card finding-card">
                <div className="meta">
                  <span className="pill">Community</span>
                  <span>{id}</span>
                  <a href={"/people/" + handle}>@{handle}</a>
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
                    {methods[draft.proof.method as keyof typeof methods][0]} ·{" "}
                    {draft.meta?.paperTitle || draft.doi}
                  </a>
                </h3>
                <p>
                  {draft.location} · {draft.excerpt}
                </p>
                <div className="actions">
                  <Replay proof={draft.proof} />
                  <a href={"/pcve/" + id}>Verify or challenge →</a>
                  <a href={paperLink(draft.doi)}>Paper dossier</a>
                </div>
              </article>
            );
          })}

          {matchingComments.map(({ number, comment, handle, created }) => {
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
                  <a href={"/people/" + handle}>@{handle}</a>
                  <span>{new Date(created).toLocaleDateString()}</span>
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
                  {query.trim() && (
                    <>
                      {" "}
                      You can{" "}
                      <a href={"/audit?q=" + encodeURIComponent(query)}>
                        run an automated paper scan
                      </a>
                      {directId && (
                        <>
                          {" "}
                          or{" "}
                          <a href={paperLink(directId)}>
                            open the paper dossier to start a discussion
                          </a>
                        </>
                      )}
                      .
                    </>
                  )}
                </p>
              </div>
            )}
        </section>

        <aside>
          <h2>Tools &amp; workflows</h2>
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
              Independently check open findings, earn public credit, or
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
