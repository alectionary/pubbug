"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  Crosshair,
  Download,
  ExternalLink,
  FileSearch,
  FileText,
  Layers,
  MessageSquare,
  Pin,
  Search,
  Send,
  ShieldAlert,
  X,
} from "lucide-react";
import {
  calculate,
  isProofMethod,
  isProofOperator,
  methods,
  type Draft,
  type Proof,
  type ProofMethod,
  type ProofOperator,
} from "@/lib/proof";
import {
  exportDossierMarkdown,
  exportWorkflowReport,
  extractSections,
  findQuoteSpan,
  findings,
  summarizeVerification,
  type Decision,
  type ExportFormat,
  type ForensicHit,
  type Session,
} from "@/lib/studio";
import {
  countDossierAttachments,
  emptyDossierAssets,
  type DossierAssets,
} from "@/lib/dossier";
import { Copy, Submit } from "../Submit";
import { EvidencePane, type SubLens } from "./EvidencePane";

export type InspectorTab = "forensics" | "paper" | "lenses" | "findings" | "calculator";

const EQUALITY_ONLY = new Set([
  "grim",
  "frequency",
  "f1Bound",
  "accuracyRange",
  "ciBound",
]);

export function PaperInspector({
  session,
  forensics,
  tab,
  onTabChange,
  highlightQuote,
  onClearHighlight,
  onJumpToQuote,
  onAskAbout,
  onDecide,
  onPinDraft,
  onUpdateNotes,
  dossierAssets,
  preferredSubLens,
  onUpdateDossierAssets,
}: {
  session: Session;
  forensics: ForensicHit[];
  tab: InspectorTab;
  onTabChange: (t: InspectorTab) => void;
  highlightQuote: string;
  onClearHighlight: () => void;
  onJumpToQuote: (quote: string) => void;
  onAskAbout: (promptText: string, excerpt?: string) => void;
  onDecide: (key: string, decision: Decision) => void;
  onPinDraft: (draft: Draft) => void;
  onUpdateNotes: (notes: string) => void;
  dossierAssets?: DossierAssets | undefined;
  preferredSubLens?: SubLens | undefined;
  onUpdateDossierAssets?: ((next: DossierAssets, summary: string) => void) | undefined;
}) {
  const [forensicFilter, setForensicFilter] = useState<string>("all");
  const [paperSearch, setPaperSearch] = useState("");
  const [activeMatch, setActiveMatch] = useState(0);
  const [section, setSection] = useState<{start: number; end: number} | null>(null);
  const [selectedExcerpt, setSelectedExcerpt] = useState("");
  const [submitDraftKey, setSubmitDraftKey] = useState<string | null>(null);
  const [forensicSubmitId, setForensicSubmitId] = useState<string | null>(null);

  const [calcMethod, setCalcMethod] = useState<ProofMethod>("percent");
  const [calcInputs, setCalcInputs] = useState<string[]>(["3", "8"]);
  const [calcOp, setCalcOp] = useState<ProofOperator>("=");
  const [calcReported, setCalcReported] = useState("75.0");
  const [calcLocation, setCalcLocation] = useState("Table 1");
  const [calcExcerpt, setCalcExcerpt] = useState("");
  const [calcAssumption, setCalcAssumption] = useState(
    "Assumes unweighted counts and exact printed values.",
  );

  const paperBoxRef = useRef<HTMLDivElement>(null);

  const sections = useMemo(() => extractSections(session.text), [session.text]);

  const ledger = useMemo(() => findings(session), [session]);
  const ledgerKey = `${session.id}:${session.pinnedDrafts?.length ?? 0}:${session.reviews.length}`;
  const [filterState, setFilterState] = useState<{
    key: string;
    value: "all" | Decision;
  }>({ key: "", value: "all" });
  const filter = filterState.key === ledgerKey ? filterState.value : "all";
  const setFilter = (value: "all" | Decision) =>
    setFilterState({ key: ledgerKey, value });
  const visible = ledger.filter(e => filter === "all" || e.decision === filter);
  const retained = ledger.filter(e => e.decision === "retain").length;
  const pending = ledger.filter(e => e.decision === "pending").length;

  const highlightSpan = useMemo(() => {
    if (!highlightQuote) return null;
    return findQuoteSpan(session.text, highlightQuote);
  }, [session.text, highlightQuote]);

  const effectivePaperSearch = highlightQuote ? "" : paperSearch;
  const effectiveSection = highlightQuote ? null : section;

  const searchMatches = useMemo(() => {
    const q = effectivePaperSearch.trim();
    if (q.length < 2) return [];
    const pattern = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
    const hits: { start: number; end: number }[] = [];
    for (const match of session.text.matchAll(pattern)) {
      hits.push({start: match.index, end: match.index + match[0].length});
      if (hits.length === 120) break;
    }
    return hits;
  }, [session.text, effectivePaperSearch]);

  const activeSearch = searchMatches[activeMatch] || null;
  const focus = highlightSpan || effectiveSection || activeSearch;
  const focusStart = focus?.start ?? -1;

  useEffect(() => {
    if (tab !== "paper" || focusStart < 0) return;
    const id = setTimeout(() => {
      const target = paperBoxRef.current?.querySelector(
        "mark.studio-mark-active",
      );
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 40);
    return () => clearTimeout(id);
  }, [tab, focusStart]);

  const renderedPaper = useMemo(() => {
    const text = session.text;
    if (!focus) return text;
    return (
      <>
        {text.slice(0, focus.start)}
        <mark className="studio-mark-active">
          {text.slice(focus.start, focus.end)}
        </mark>
        {text.slice(focus.end)}
      </>
    );
  }, [session.text, focus]);

  function clearHighlight() {
    setSection(null);
    setPaperSearch("");
    setActiveMatch(0);
    onClearHighlight();
  }

  function openSection(offset: number) {
    clearHighlight();
    const start = offset + (session.text.slice(offset).match(/^\s*/)?.[0].length || 0);
    const lineEnd = session.text.indexOf("\n", start);
    setSection({ start, end: Math.min(start + 60, lineEnd < 0 ? session.text.length : lineEnd) });
  }

  useEffect(() => {
    if (tab !== "paper") return;
    function handleSelection() {
      const selection = window.getSelection();
      const reader = paperBoxRef.current;
      if (!selection || !reader?.contains(selection.anchorNode) || !reader.contains(selection.focusNode)) return;
      const text = selection.toString().trim();
      setSelectedExcerpt(text.length >= 6 && text.length <= 1500 ? text : "");
    }
    document.addEventListener("selectionchange", handleSelection);
    return () => document.removeEventListener("selectionchange", handleSelection);
  }, [tab]);

  function loadIntoCalculator(draft: Draft) {
    const m = draft.proof.method as keyof typeof methods;
    if (!Object.hasOwn(methods, m)) return;
    setCalcMethod(m);
    setCalcInputs(draft.proof.inputs.map(String));
    setCalcOp(draft.proof.operator);
    setCalcReported(draft.proof.reported);
    setCalcLocation(draft.location || "Table 1");
    setCalcExcerpt(draft.excerpt || "");
    setCalcAssumption(draft.assumption || "");
    onTabChange("calculator");
  }

  const calcProof: Proof = {
    method: calcMethod,
    inputs: calcInputs.map((v) => (v.trim() === "" ? NaN : Number(v))),
    operator: EQUALITY_ONLY.has(calcMethod) ? "=" : calcOp,
    reported: calcReported.trim(),
  };

  let calcResult: ReturnType<typeof calculate> | null = null;
  let calcError = "";
  try {
    calcResult = calculate(calcProof);
  } catch (e) {
    calcError = (e as Error).message;
  }

  const filteredForensics = useMemo(() => {
    if (forensicFilter === "all") return forensics;
    return forensics.filter((f) => f.kind === forensicFilter);
  }, [forensics, forensicFilter]);

  const countsByKind = useMemo(() => {
    const counts: Record<string, number> = {
      arithmetic: 0,
      statcheck: 0,
      grim: 0,
      phrase: 0,
      metadata: 0,
    };
    for (const f of forensics) counts[f.kind] = (counts[f.kind] || 0) + 1;
    return counts;
  }, [forensics]);

  const receipt = useMemo(
    () => summarizeVerification(session, forensics),
    [session, forensics],
  );
  const [exportFormat, setExportFormat] = useState<ExportFormat>(() =>
    session.workflow === "presubmit"
      ? "presubmit"
      : session.workflow === "peer-review"
        ? "peer-review"
        : "dossier",
  );
  const dossierMarkdown = () => exportDossierMarkdown(session);
  const formattedExport = () => exportWorkflowReport(session, exportFormat, forensics);

  return (
    <aside id="studio-inspector-pane" className="studio-inspector" aria-label="Paper inspector">
      <div className="studio-inspector-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "forensics"}
          className={tab === "forensics" ? "active" : ""}
          onClick={() => onTabChange("forensics")}
        >
          <ShieldAlert size={14} />
          <span>Forensics</span>
          <b className={forensics.length > 0 ? "tab-badge warn" : "tab-badge"}>
            {forensics.length}
          </b>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "paper"}
          className={tab === "paper" ? "active" : ""}
          onClick={() => onTabChange("paper")}
        >
          <FileText size={14} />
          <span>Paper</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "lenses"}
          className={tab === "lenses" ? "active" : ""}
          onClick={() => onTabChange("lenses")}
        >
          <Layers size={14} />
          <span>Lenses</span>
          {(() => {
            const count = countDossierAttachments(dossierAssets);
            return count > 0 ? <b className="tab-badge">{count}</b> : null;
          })()}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "findings"}
          className={tab === "findings" ? "active" : ""}
          onClick={() => onTabChange("findings")}
        >
          <ClipboardCheck size={14} />
          <span>Findings</span>
          <b className={ledger.length > 0 ? "tab-badge danger" : "tab-badge"}>
            {ledger.length}
          </b>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "calculator"}
          className={tab === "calculator" ? "active" : ""}
          onClick={() => onTabChange("calculator")}
        >
          <Calculator size={14} />
          <span>Calc</span>
        </button>
      </div>

      <div className="studio-inspector-body">
        {tab === "forensics" && (
          <div className="inspector-pane">
            <div className="verification-receipt" aria-label="Verification receipt">
              {receipt.consistent > 0 ? (
                <span className="receipt-pill receipt-ok">
                  <CheckCircle2 size={12} />
                  {receipt.consistent} consistent
                </span>
              ) : receipt.flagged === 0 ? (
                <span className="receipt-pill receipt-ok">
                  <CheckCircle2 size={12} />
                  No automatic flags
                </span>
              ) : (
                <span className="receipt-pill">Text screened locally</span>
              )}
              <span className={receipt.flagged > 0 ? "receipt-pill receipt-warn" : "receipt-pill"}>
                {receipt.flagged} to check
              </span>
              {receipt.explained > 0 && (
                <span className="receipt-pill">{receipt.explained} explained</span>
              )}
              {receipt.retained > 0 && (
                <span className="receipt-pill receipt-danger">{receipt.retained} retained</span>
              )}
            </div>
            <div className="inspector-lead-bar">
              <small>
                {forensics.length ? "Browser checks flagged these passages. Use Locate to read the context. Pin a calculation to Findings to keep or explain it." : "Browser checks cover the text shown in Paper."}
              </small>
              {forensics.length > 0 && (
                <div className="inspector-filter-row">
                  <button
                    type="button"
                    className={
                      forensicFilter === "all" ? "chip-btn active" : "chip-btn"
                    }
                    onClick={() => setForensicFilter("all")}
                  >
                    All ({forensics.length})
                  </button>
                  {(
                    [
                      ["arithmetic", "Numbers"],
                      ["statcheck", "StatCheck"],
                      ["grim", "GRIM"],
                      ["phrase", "Phrases"],
                      ["metadata", "Status"],
                    ] as const
                  )
                    .filter(([k]) => (countsByKind[k] ?? 0) > 0)
                    .map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        className={
                          forensicFilter === k ? "chip-btn active" : "chip-btn"
                        }
                        onClick={() => setForensicFilter(k)}
                      >
                        {label} ({countsByKind[k]})
                      </button>
                    ))}
                </div>
              )}
            </div>

            {filteredForensics.length === 0 ? (
              <div className="inspector-empty">
                <CheckCircle2 size={20} />
                <strong>No leads in the loaded text</strong>
                <p>
                  These checks can miss tables, images and missing sections. Compare the source with the numbers in the paper.
                </p>
                <button className="run" onClick={() => onTabChange("paper")}>Read the paper</button>
              </div>
            ) : (
              <div className="forensic-list">
                {filteredForensics.map((hit) => {
                  const hitDraft = hit.draft;
                  return (
                  <article
                    key={hit.id}
                    className={`forensic-card sev-${hit.severity}`}
                  >
                    <div className="forensic-card-head">
                      <span
                        className={`pill ${
                          hit.severity === "critical"
                            ? "pill-retracted"
                            : hit.severity === "high"
                              ? "pill-challenge"
                              : "pill-muted"
                        }`}
                      >
                        {hit.label}
                      </span>
                    </div>
                    <blockquote className="forensic-quote">
                      {hit.excerpt}
                    </blockquote>
                    {(hit.reported || hit.computed) && (
                      <div className="forensic-math">
                        {hit.reported && (
                          <span>
                            Reported <code>{hit.reported}</code>
                          </span>
                        )}
                        {hit.computed && (
                          <span>
                            Computed <code>{hit.computed}</code>
                          </span>
                        )}
                      </div>
                    )}
                    <p className="forensic-detail">{hit.detail}</p>
                    <div className="forensic-actions">
                      {hit.kind !== "metadata" && (
                        <button
                          type="button"
                          className="chip-btn"
                          onClick={() => onJumpToQuote(hit.excerpt)}
                        >
                          <Crosshair size={12} />
                          Locate
                        </button>
                      )}
                      <button
                        type="button"
                        className="chip-btn"
                        onClick={() =>
                          onAskAbout(
                            `Verify whether "${hit.excerpt}" is a genuine discrepancy (${hit.label}${hit.computed ? `, computed ${hit.computed}` : ""}) or has a benign explanation in context.`,
                            hit.excerpt,
                          )
                        }
                      >
                        <MessageSquare size={12} />
                        Ask about this passage
                      </button>
                      {hitDraft && (
                        <>
                          <button
                            type="button"
                            className="chip-btn"
                            onClick={() => loadIntoCalculator(hitDraft)}
                          >
                            <Calculator size={12} />
                            Calc
                          </button>
                          <button
                            type="button"
                            className="chip-btn"
                            onClick={() => {
                              onPinDraft(hitDraft);
                              onTabChange("findings");
                            }}
                          >
                            <Pin size={12} />
                            Pin to Findings
                          </button>
                          <button
                            type="button"
                            className="chip-btn"
                            disabled={!findQuoteSpan(session.text, hitDraft.excerpt)}
                            onClick={() =>
                              setForensicSubmitId(
                                forensicSubmitId === hit.id ? null : hit.id,
                              )
                            }
                          >
                            <Send size={12} />
                            {forensicSubmitId === hit.id
                              ? "Close draft"
                              : "Submit proof"}
                          </button>
                        </>
                      )}
                    </div>
                    {forensicSubmitId === hit.id && hitDraft && (
                      <div className="inspector-inline-submit">
                        <Submit initial={hitDraft} />
                      </div>
                    )}
                  </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === "paper" && (
          <div className="inspector-pane paper-pane">
            <div className="paper-meta-strip">
              <div className="paper-meta-links">
                <span>{session.text.length.toLocaleString()} chars</span>
                {session.journal && <span>{session.journal}</span>}
                {session.year && <span>{session.year}</span>}
                {session.doi && (
                  <a
                    href={"/paper/" + encodeURIComponent(session.doi)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Dossier <ExternalLink size={11} />
                  </a>
                )}
                {session.openAccessUrl && (
                  <a
                    href={session.openAccessUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Source <ExternalLink size={11} />
                  </a>
                )}
              </div>
              <small>{session.coverage}</small>
              {session.existing.length > 0 && (
                <div className="paper-existing-row">
                  <AlertTriangle size={13} />
                  <span>Already reported:</span>
                  {session.existing.map((id) => (
                    <a key={id} href={"/pcve/" + id}>
                      {id}
                    </a>
                  ))}
                </div>
              )}
            </div>

            <div className="paper-toolbar">
              <div className="paper-search">
                <Search size={14} />
                <input
                  value={effectivePaperSearch}
                  onChange={(e) => {
                    onClearHighlight();
                    setSection(null);
                    setActiveMatch(0);
                    setPaperSearch(e.target.value);
                  }}
                  onKeyDown={e => {
                    if (e.key === "Escape") {
                      clearHighlight();
                    } else if (e.key === "Enter" && searchMatches.length) {
                      onClearHighlight();
                      setActiveMatch((activeMatch + (e.shiftKey ? -1 : 1) + searchMatches.length) % searchMatches.length);
                    }
                  }}
                  placeholder="Find in paper (table, p =, N = …)"
                  aria-label="Search paper text"
                />
                {effectivePaperSearch.trim().length > 1 && !searchMatches.length && <span className="paper-search-count" role="status">No matches</span>}
                {searchMatches.length > 0 && (
                  <span className="paper-search-count">
                    {activeMatch + 1}/{searchMatches.length}{searchMatches.length === 120 ? "+" : ""}
                  </span>
                )}
                {searchMatches.length > 1 && (
                  <>
                    <button
                      type="button"
                      className="icon-mini"
                      aria-label="Previous match"
                      onClick={() =>
                        setActiveMatch(
                          (activeMatch - 1 + searchMatches.length) %
                            searchMatches.length,
                        )
                      }
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="icon-mini"
                      aria-label="Next match"
                      onClick={() =>
                        setActiveMatch((activeMatch + 1) % searchMatches.length)
                      }
                    >
                      ↓
                    </button>
                  </>
                )}
              </div>
              {highlightQuote && (
                <div className="paper-highlight-pill">
                  <FileSearch size={13} />
                  <span>
                    {highlightSpan
                      ? "Highlighted quote"
                      : "Quote not found verbatim"}
                  </span>
                  <button
                    type="button"
                    className="icon-mini"
                    aria-label="Clear highlight"
                    onClick={clearHighlight}
                  >
                    <X size={12} />
                  </button>
                </div>
              )}
            </div>

            {sections.length > 0 && (
              <div className="paper-sections">
                {sections.map((sec) => (
                  <button
                    key={sec.label + sec.offset}
                    type="button"
                    className="chip-btn"
                    onClick={() => openSection(sec.offset)}
                  >
                    {sec.label}
                  </button>
                ))}
              </div>
            )}

            {selectedExcerpt && (
              <div className="paper-selection-bar">
                <span>
                  Selected ({selectedExcerpt.length} chars): “
                  {selectedExcerpt.slice(0, 72)}
                  {selectedExcerpt.length > 72 ? "…" : ""}”
                </span>
                <div className="forensic-actions">
                  <button
                    type="button"
                    className="chip-btn active"
                    onClick={() => {
                      onAskAbout(
                        "Audit the attached excerpt carefully. Check every number, percentage, denominator, and statistic.",
                        selectedExcerpt,
                      );
                      setSelectedExcerpt("");
                    }}
                  >
                    <MessageSquare size={12} />
                    Audit selection
                  </button>
                  <button
                    type="button"
                    className="chip-btn"
                    onClick={() => {
                      setCalcExcerpt(selectedExcerpt.slice(0, 400));
                      onTabChange("calculator");
                      setSelectedExcerpt("");
                    }}
                  >
                    <Calculator size={12} />
                    To calc
                  </button>
                  <button
                    type="button"
                    className="icon-mini"
                    aria-label="Clear selection"
                    onClick={() => setSelectedExcerpt("")}
                  >
                    <X size={12} />
                  </button>
                </div>
              </div>
            )}

            <div
              ref={paperBoxRef}
              className="studio-source studio-paper-reader"
              aria-label="Paper text"
            >
              {renderedPaper}
            </div>
          </div>
        )}

        {tab === "lenses" && (
          <EvidencePane
            session={session}
            assets={dossierAssets ?? emptyDossierAssets()}
            initialSubLens={preferredSubLens}
            onAssetsChange={(next, summary) => onUpdateDossierAssets?.(next, summary)}
            onAskAbout={onAskAbout}
          />
        )}

        {tab === "findings" && (
          <div className="inspector-pane">
            <div className="inspector-lead-bar">
              <small>
                {pending} to review · {retained} retained · {ledger.length - retained - pending} explained
                <br />
                Check the source and assumptions. Retain keeps a finding for export. Explained sets it aside. The full dossier includes private notes and agent reports.
              </small>
              <div className="forensic-actions">
                {retained > 0 && <Copy label="Copy retained evidence" value={() => exportDossierMarkdown(session, true)} />}
                <Copy label="Copy full dossier" value={dossierMarkdown} />
                <select
                  aria-label="Export template"
                  className="export-template-select"
                  value={exportFormat}
                  onChange={(e) => setExportFormat(e.target.value as ExportFormat)}
                >
                  <option value="presubmit">Pre-submission receipt</option>
                  <option value="peer-review">Peer review notes</option>
                  <option value="author-query">Author query email</option>
                  <option value="pubpeer">PubPeer neutral draft</option>
                  <option value="dossier">Full audit dossier</option>
                </select>
                <Copy label="Copy template" value={formattedExport} />
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => {
                    const a = document.createElement("a");
                    a.href = URL.createObjectURL(
                      new Blob([formattedExport()], { type: "text/markdown" }),
                    );
                    a.download =
                      (session.doi || session.title)
                        .replace(/[^a-z0-9]+/gi, "-")
                        .slice(0, 48) + `-${exportFormat}.md`;
                    a.click();
                    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
                  }}
                >
                  <Download size={12} />
                  Download .md
                </button>
              </div>
            </div>

            {ledger.length > 0 && (
              <div className="review-filter" role="group" aria-label="Filter findings">
                {(["all", "pending", "retain", "explained"] as const).map((value, i) => (
                  <button key={value} type="button" aria-pressed={value === filter}
                    onClick={() => setFilter(value)}>
                    {["All", "To review", "Retained", "Explained"][i]} {[ledger.length, pending, retained, ledger.length - pending - retained][i]}
                  </button>
                ))}
              </div>
            )}
            {ledger.length > 0 && !visible.length && (
              <div className="inspector-empty">
                <strong>{filter === "pending" ? "All findings reviewed" : "No findings in this group"}</strong>
                <button className="run" type="button" onClick={() => setFilter("all")}>Show all findings</button>
              </div>
            )}
            {ledger.length === 0 ? (
              <div className="inspector-empty">
                <ClipboardCheck size={20} />
                <strong>No calculations to review yet</strong>
                <p>
                  Run an audit with Codex or Claude, or pin a calculation from Forensics to review it here.
                </p>
              </div>
            ) : (
              <div className="forensic-list">
                {visible.map((entry) => {
                  let run: ReturnType<typeof calculate> | null = null;
                  try {
                    run = calculate(entry.draft.proof);
                  } catch {}
                  return (
                    <article
                      key={entry.key}
                      className={"forensic-card review-" + entry.decision}
                    >
                      <div className="forensic-card-head">
                        <span className="pill pill-retracted">
                          {entry.draft.location}
                        </span>
                        {entry.paired && (
                          <span className="pill pill-verified">
                            Matched in both blind reviews
                          </span>
                        )}
                      </div>
                      {run && (
                        <div className="forensic-math">
                          <code>{run.formula}</code>
                          <span>
                            Reported {entry.draft.proof.operator}{" "}
                            {entry.draft.proof.reported} · Computed{" "}
                            <b>{run.result}</b>
                          </span>
                        </div>
                      )}
                      <blockquote className="forensic-quote">
                        {entry.draft.excerpt}
                      </blockquote>
                      <p className="proof-assumption">{entry.draft.assumption}</p>
                      <small>Sources: {entry.sources.join(" · ")}</small>
                      <div className="forensic-actions" role="group" aria-label="Review decision">
                        {(["pending", "retain", "explained"] as const).map((value, i) => (
                          <button key={value} type="button" aria-pressed={entry.decision === value} disabled={value === "retain" && !entry.located}
                            className={entry.decision === value ? "chip-btn active" : "chip-btn"}
                            onClick={() => {
                              onDecide(entry.key, value);
                              setSubmitDraftKey(null);
                            }}>
                            {["To review", "Retain", "Explained"][i]}
                          </button>
                        ))}
                      </div>
                      {!entry.located && <p className="proof-assumption">Quote missing from loaded text. Check the original and pin a corrected excerpt in the calculator.</p>}
                      <div className="forensic-actions">
                        <button
                          type="button"
                          className="chip-btn"
                          disabled={!entry.located}
                          onClick={() => onJumpToQuote(entry.draft.excerpt)}
                        >
                          <Crosshair size={12} />
                          Locate
                        </button>
                        <button
                          type="button"
                          className="chip-btn"
                          onClick={() => loadIntoCalculator(entry.draft)}
                        >
                          <Calculator size={12} />
                          Edit in calc
                        </button>
                        <button
                          type="button"
                          className="chip-btn active"
                          disabled={!entry.located || entry.decision === "explained"}
                          onClick={() =>
                            setSubmitDraftKey(
                              submitDraftKey === entry.key ? null : entry.key,
                            )
                          }
                        >
                          <Send size={12} />
                          {submitDraftKey === entry.key
                            ? "Close editor"
                            : "Review for submission"}
                        </button>
                      </div>
                      {entry.located && entry.decision !== "explained" && submitDraftKey === entry.key && (
                        <div className="inspector-inline-submit">
                          <Submit initial={entry.draft} />
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            <div className="inspector-notes">
              <label>
                Auditor scratchpad
                <textarea
                  rows={4}
                  value={session.notes || ""}
                  onChange={(e) => onUpdateNotes(e.target.value)}
                  placeholder="Track denominators, table anomalies, author clarifications, or follow-up questions…"
                />
              </label>
            </div>
          </div>
        )}

        {tab === "calculator" && (
          <div className="inspector-pane calc-pane">
            <div className="inspector-lead-bar">
              <small>
                Live PubBug verification engine · 21 deterministic checks
              </small>
            </div>
            <label>
              Method
              <select
                value={calcMethod}
                onChange={(e) => {
                  const next = e.target.value;
                  if (!isProofMethod(next)) return;
                  setCalcMethod(next);
                  setCalcInputs(methods[next].slice(1).map(() => ""));
                  setCalcOp("=");
                  setCalcReported("");
                }}
              >
                {Object.entries(methods).map(([k, [label]]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div className="calc-fields">
              {methods[calcMethod].slice(1).map((label, i) => (
                <label key={label}>
                  {label}
                  <input
                    type="number"
                    step="any"
                    value={calcInputs[i] ?? ""}
                    onChange={(e) =>
                      setCalcInputs(
                        calcInputs.map((v, j) => (i === j ? e.target.value : v)),
                      )
                    }
                  />
                </label>
              ))}
              {!EQUALITY_ONLY.has(calcMethod) && (
                <label>
                  Relation
                  <select
                    value={calcOp}
                    onChange={(e) => {
                      if (isProofOperator(e.target.value)) setCalcOp(e.target.value);
                    }}
                  >
                    {["=", "<", ">", "<=", ">="].map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Reported value
                <input
                  value={calcReported}
                  onChange={(e) => setCalcReported(e.target.value)}
                  placeholder="Keep trailing zeros"
                />
              </label>
            </div>

            <div
              className="bench-result scenario"
              data-state={
                calcResult
                  ? calcResult.inconclusive
                    ? "inconclusive"
                    : calcResult.mismatch
                      ? "mismatch"
                      : "consistent"
                  : undefined
              }
            >
              {calcResult ? (
                <>
                  <b>
                    {calcResult.result} ·{" "}
                    {calcResult.inconclusive
                      ? "Inconclusive"
                      : calcResult.mismatch
                        ? "Discrepancy"
                        : "Consistent"}
                  </b>
                  <code>{calcResult.formula}</code>
                </>
              ) : (
                <small>{calcError}</small>
              )}
            </div>

            <label>
              Location
              <input
                value={calcLocation}
                onChange={(e) => setCalcLocation(e.target.value)}
                placeholder="Table 2, row 3"
              />
            </label>
            <label>
              Source excerpt
              <textarea
                rows={2}
                value={calcExcerpt}
                onChange={(e) => setCalcExcerpt(e.target.value)}
                placeholder="Exact quote from paper"
              />
            </label>
            <label>
              Assumption
              <textarea
                rows={2}
                value={calcAssumption}
                onChange={(e) => setCalcAssumption(e.target.value)}
              />
            </label>

            <div className="forensic-actions">
              <button
                type="button"
                className="chip-btn active"
                disabled={!calcResult?.mismatch || calcResult.inconclusive}
                onClick={() => {
                  const draft: Draft = {
                    doi: session.doi,
                    location: calcLocation.trim() || "Manual check",
                    excerpt:
                      calcExcerpt.trim() ||
                      `${calcResult?.formula || calcMethod} reported ${calcProof.operator} ${calcProof.reported}`,
                    assumption:
                      calcAssumption.trim() ||
                      "Assumes exact printed values and unweighted counts.",
                    agent: "manual-calculator",
                    proof: calcProof,
                  };
                  onPinDraft(draft);
                  onTabChange("findings");
                }}
              >
                <Pin size={12} />
                Pin to Findings
              </button>
              <button
                type="button"
                className="chip-btn"
                disabled={!calcResult}
                onClick={() =>
                  onAskAbout(
                    `Check my calculation (${calcResult?.formula} → ${calcResult?.result}, paper reports ${calcProof.operator} ${calcProof.reported}) at ${calcLocation || "the paper"}. Confirm the inputs from the text and check for alternative explanations.`,
                    calcExcerpt || undefined,
                  )
                }
              >
                <MessageSquare size={12} />
                Ask about this passage
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
