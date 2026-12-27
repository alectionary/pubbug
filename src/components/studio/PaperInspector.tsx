"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Calculator,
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
  ScanSearch,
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
  draftEvidence,
  type Decision,
  type ExportFormat,
  type StudioScan,
  type Session,
} from "@/lib/studio";
import type { DossierAssets } from "@/lib/dossier";

function emptyDossierAssets(): DossierAssets {
  return {
    sheetReport: null,
    images: [],
    curves: [],
    codeReport: null,
    bibResult: null,
    attachedNames: [],
  };
}

function countDossierAttachments(assets: DossierAssets | undefined): number {
  if (!assets) return 0;
  return (
    (assets.sheetReport ? 1 : 0) +
    assets.images.length +
    (assets.curves.length > 0 ? 1 : 0) +
    (assets.codeReport ? 1 : 0) +
    (assets.bibResult ? 1 : 0)
  );
}
import { calculationLabels } from "@/lib/studio-evidence";
import { CalculationChecks, CalculationComparison } from "./CalculationChecks";
import { moveBetweenTabs } from "./tabNavigation";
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
  scan,
  readingId,
  sheetIndex,
  setSheetIndex,
  selectReading,
  tab,
  onTabChange,
  highlightQuote,
  highlightOffset,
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
  scan: StudioScan;
  readingId: string | undefined;
  sheetIndex: number;
  setSheetIndex: (index:number) => void;
  selectReading: (id: string) => void;
  tab: InspectorTab;
  onTabChange: (t: InspectorTab) => void;
  highlightQuote: string;
  highlightOffset: number | undefined;
  onClearHighlight: () => void;
  onJumpToQuote: (quote: string, position?: number) => void;
  onAskAbout: (promptText: string, excerpt?: string) => void;
  onDecide: (key: string, decision: Decision) => void;
  onPinDraft: (draft: Draft) => void;
  onUpdateNotes: (notes: string) => void;
  dossierAssets?: DossierAssets | undefined;
  preferredSubLens?: SubLens | undefined;
  onUpdateDossierAssets?: ((next: DossierAssets, summary: string) => void) | undefined;
}) {
  const [paperSearch, setPaperSearch] = useState("");
  const [activeMatch, setActiveMatch] = useState(0);
  const [section, setSection] = useState<{start: number; end: number} | null>(null);
  const [selectedExcerpt, setSelectedExcerpt] = useState("");
  const canSubmit = !session.practice && (!session.workflow || session.workflow === "audit");
  const [submitDraftKey, setSubmitDraftKey] = useState<string | null>(null);

  const [calcMethod, setCalcMethod] = useState<ProofMethod>("percent");
  const [calcInputs, setCalcInputs] = useState<string[]>(["", ""]);
  const [calcOp, setCalcOp] = useState<ProofOperator>("=");
  const [calcReported, setCalcReported] = useState("");
  const [calcLocation, setCalcLocation] = useState("");
  const [calcExcerpt, setCalcExcerpt] = useState("");
  const [calcAssumption, setCalcAssumption] = useState("");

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
    if (highlightOffset !== undefined && highlightOffset >= 0 && session.text.startsWith(highlightQuote, highlightOffset)) {
      return {start:highlightOffset,end:highlightOffset+highlightQuote.length};
    }
    return findQuoteSpan(session.text, highlightQuote);
  }, [session.text, highlightQuote, highlightOffset]);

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
        target.scrollIntoView({ behavior: "instant", block: "center" });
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
    setCalcLocation(draft.location);
    setCalcExcerpt(draft.excerpt || "");
    setCalcAssumption(draft.assumption || "");
    switchTab("calculator");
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

  const manualDraft: Draft = {
    doi: session.doi,
    location: calcLocation.trim(),
    excerpt: calcExcerpt.trim(),
    assumption: calcAssumption.trim(),
    agent: "manual-calculator",
    proof: calcProof,
  };
  const calcProblem = !calcResult?.mismatch || calcResult.inconclusive ? "" :
    manualDraft.excerpt.length < 8 ? "Add the exact source passage with the input numbers and reported value." :
    draftEvidence(session.text,manualDraft).problem ||
    (!manualDraft.location ? "Add the source location." :
      manualDraft.assumption.length < 8 ? "Describe the assumption behind this calculation." : "");
  const flagged = scan.calculations.filter(row => row.outcome === "flagged").length;
  const tabs = [
    {id:"forensics", name:"Checks", Icon:ScanSearch, count:flagged},
    {id:"paper", name:"Paper", Icon:FileText, count:0},
    {id:"lenses", name:"Files", Icon:Layers, count:countDossierAttachments(dossierAssets)},
    {id:"findings", name:"Findings", Icon:ClipboardCheck, count:ledger.length},
    {id:"calculator", name:"Calc", Icon:Calculator, count:0},
  ] as const;
  const ledgerVersion = ledgerKey + ledger.map(e=>e.decision).join();
  const tabBar = useRef<HTMLDivElement>(null);

  function switchTab(next: InspectorTab) {
    onTabChange(next);
    const button = tabBar.current?.querySelector<HTMLButtonElement>(`#audit-tab-${next}`);
    button?.focus({preventScroll:true});
    if (button && window.matchMedia("(max-width:1120px)").matches) {
      tabBar.current?.scrollIntoView({block:"start",behavior:"instant"});
    }
  }

  function pinForReview(draft: Draft) {
    onPinDraft(draft);
    setFilter("all");
    switchTab("findings");
  }

  return (
    <aside id="studio-inspector-pane" className="studio-inspector" aria-label="Paper inspector">
      <div className="studio-inspector-tabs" role="tablist" tabIndex={-1} aria-label="Inspect the paper" ref={tabBar} onKeyDown={moveBetweenTabs}>
        {tabs.map(({id,name,Icon,count}) => <button
          key={id}
          type="button" role="tab" id={"audit-tab-"+id}
          aria-controls="audit-pane"
          aria-selected={tab === id}
          tabIndex={tab === id ? 0 : -1}
          className={tab === id ? "active" : ""}
          onClick={() => onTabChange(id)}
        >
          <Icon size={15}/>
          <span>{name}</span>
          {count > 0 && <b className={id === "forensics" ? "tab-badge warn" : "tab-badge"}>{count}</b>}
        </button>)}
      </div>
      <div className="studio-inspector-body" key={tab} role="tabpanel" tabIndex={0} id="audit-pane" aria-labelledby={"audit-tab-"+tab}>
        {tab === "forensics" && (
          <CalculationChecks
            scan={scan} session={session} readingId={readingId} selectReading={selectReading}
            sheetIndex={sheetIndex} setSheetIndex={setSheetIndex}
            locate={onJumpToQuote}
            pin={pinForReview}
            edit={loadIntoCalculator}
            ask={onAskAbout}
            read={() => switchTab("paper")}
            review={() => {setFilter("all");switchTab("findings");}}
            manual={() => switchTab("calculator")}
          />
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
                  <span>Existing reports</span>
                  {session.existing.map((id) => (
                    <a key={id} href={"/pcve/" + encodeURIComponent(id)}>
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
                  Selected ({selectedExcerpt.length} chars): "
                  {selectedExcerpt.slice(0, 72)}
                  {selectedExcerpt.length > 72 ? "…" : ""}"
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
                      switchTab("calculator");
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
          <>
          {session.dossierSummary && !countDossierAttachments(dossierAssets) && (
            <details className="saved-file-summary" open>
              <summary>Saved file summary</summary>
              <p>Reattach original files to inspect them again; attaching replaces the saved summary.</p>
              <pre>{session.dossierSummary}</pre>
            </details>
          )}
          <EvidencePane
            session={session}
            assets={dossierAssets ?? emptyDossierAssets()}
            initialSubLens={preferredSubLens}
            onAssetsChange={(next, summary) => onUpdateDossierAssets?.(next, summary)}
            onAskAbout={onAskAbout}
          />
          </>
        )}

        {tab === "findings" && (
          <div className="inspector-pane">
            <div className="review-heading">
              <h3>Review the evidence</h3>
              <p>Verify each quote and assumption, then retain supported items or mark them explained.</p>
              {session.practice && <p>Practice data stays out of public submissions.</p>}
              {retained > 0 && <Copy key={ledgerVersion} label="Copy retained evidence" value={() => exportDossierMarkdown(session, true)} />}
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
                  Pin a calculation from Checks or add one in Calc. Agent findings also appear here.
                </p>
                <button className="run" onClick={() => switchTab("forensics")}>View checks</button>
              </div>
            ) : (
              <div className="forensic-list">
                {visible.map((entry) => {
                  let run: ReturnType<typeof calculationLabels> | null = null;
                  try {
                    run = calculationLabels(entry.draft.proof);
                  } catch {}
                  return (
                    <article
                      key={entry.key}
                      className={"forensic-card review-" + entry.decision}
                    >
                      <div className="forensic-card-head">
                        <strong>{entry.draft.location}</strong>
                        {entry.paired && (
                          <span className="pill pill-verified">
                            Matched in both blind reviews
                          </span>
                        )}
                      </div>
                      <blockquote className="forensic-quote">
                        {entry.draft.excerpt}
                      </blockquote>
                      {run && <CalculationComparison {...run} />}
                      {entry.groupQuote && <button type="button" className="chip-btn" onClick={()=>onJumpToQuote(entry.groupQuote || "")}>
                        <Crosshair size={12}/> Group size · {entry.groupQuote}
                      </button>}
                      <p className="proof-assumption">{entry.draft.assumption}</p>
                      <small>Sources: {entry.sources.join(" · ")}</small>
                      <div className="forensic-actions" role="group" aria-label="Review decision">
                        {(["pending", "retain", "explained"] as const).map((value, i) => (
                          <button key={value} type="button" aria-pressed={entry.decision === value} disabled={value === "retain" && Boolean(entry.problem)}
                            className={entry.decision === value ? "chip-btn active" : "chip-btn"}
                            onClick={() => {
                              onDecide(entry.key, value);
                              setSubmitDraftKey(null);
                            }}>
                            {["To review", "Retain", "Explained"][i]}
                          </button>
                        ))}
                      </div>
                      {entry.problem && <p className="proof-assumption" role="status">{entry.problem}</p>}
                      <div className="forensic-actions">
                        <button
                          type="button"
                          className="chip-btn"
                          disabled={!entry.located}
                          onClick={() => onJumpToQuote(entry.draft.excerpt,entry.span?.start)}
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
                        {canSubmit && <button
                          type="button"
                          className="chip-btn active"
                          disabled={Boolean(entry.problem) || entry.decision !== "retain"}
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
                        </button>}
                      </div>
                      {!entry.problem && entry.decision === "retain" && canSubmit && submitDraftKey === entry.key && (
                        <div className="inspector-inline-submit">
                          <Submit initial={entry.draft} />
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            <ReviewExports key={session.workflow} session={session} scan={scan} retained={retained} ledgerVersion={ledgerVersion}/>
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
                Enter values as printed, keeping trailing zeros and omitting % signs.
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
                    {calculationLabels(calcProof,calcResult).computed} ·{" "}
                    {calcResult.inconclusive
                      ? "Inconclusive"
                      : calcResult.mismatch
                        ? "Possible difference"
                        : "Consistent"}
                  </b>
                  <code>{calcResult.formula}</code>
                </>
              ) : (
                <small>{calcReported && calcInputs.every(value => value.trim()) ? calcError : "Enter all the values to see the calculation."}</small>
              )}
            </div>

            <label>
              Location
              <input
                maxLength={120}
                value={calcLocation}
                onChange={(e) => setCalcLocation(e.target.value)}
                placeholder="Table 2, row 3"
              />
            </label>
            <label>
              Source excerpt
              <textarea
                rows={2}
                maxLength={400}
                value={calcExcerpt}
                onChange={(e) => setCalcExcerpt(e.target.value)}
                placeholder="Exact quote from paper"
              />
            </label>
            <label>
              Assumption
              <textarea
                rows={2}
                maxLength={320}
                placeholder="What has to be true for these numbers to be comparable?"
                value={calcAssumption}
                onChange={(e) => setCalcAssumption(e.target.value)}
              />
            </label>

            {calcProblem && <small className="calculation-problem" role="status">{calcProblem}</small>}
            <div className="forensic-actions">
              <button
                type="button"
                disabled={!calcResult?.mismatch || calcResult.inconclusive || Boolean(calcProblem)}
                onClick={() => pinForReview(manualDraft)}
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

function ReviewExports({session, scan, retained, ledgerVersion}: {
  session: Session;
  scan: StudioScan;
  retained: number;
  ledgerVersion: string;
}) {
  const [exportFormat, setExportFormat] = useState<ExportFormat>(() =>
    session.workflow === "presubmit"
      ? "presubmit"
      : session.workflow === "peer-review"
        ? "peer-review"
        : "dossier",
  );
  const external = exportFormat !== "dossier" && exportFormat !== "presubmit";
  const canExport = !external || retained > 0;
  const [preview, setPreview] = useState(false);
  const formattedExport = () => exportWorkflowReport(session, exportFormat, scan);
  return (
    <div className="studio-export">
      <label>Export template
        <select value={exportFormat} onChange={event => {
          setExportFormat(event.target.value as ExportFormat);
          setPreview(false);
        }}>
          <option value="dossier">Full audit dossier</option>
          <option value="presubmit">Pre-submission receipt</option>
          <option value="peer-review">Peer review notes</option>
          <option value="author-query">Author query email</option>
          <option value="pubpeer">PubPeer neutral draft</option>
        </select>
      </label>
      <p>{!canExport ? "Retain a source-backed calculation to build this draft." :
        external ? "Exports retained evidence only. Review before sharing; nothing is sent." :
        "Private export with your notes and file summaries" + (exportFormat === "dossier" ? ", plus agent reports and unreviewed items." : ".")}</p>
      {canExport && <div className="forensic-actions">
        <button type="button" className="run" aria-expanded={preview} onClick={() => setPreview(!preview)}>{preview ? "Hide preview" : "Preview"}</button>
        <Copy key={exportFormat + ledgerVersion} label={exportFormat === "dossier" ? "Copy full dossier" : "Copy template"} value={formattedExport} />
        <button type="button" className="chip-btn" onClick={() => {
          const link = document.createElement("a");
          link.href = URL.createObjectURL(new Blob([formattedExport()], {type:"text/markdown"}));
          link.download = (session.doi || session.title).replace(/[^a-z0-9]+/gi, "-").slice(0, 48) + `-${exportFormat}.md`;
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href),1000);
        }}>
          <Download size={14}/> Download .md
        </button>
      </div>}
      {canExport && preview && <textarea aria-label="Export preview" readOnly rows={12} value={formattedExport()}/>}
    </div>
  );
}
