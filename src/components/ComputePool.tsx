"use client";

import { useState, type FormEvent } from "react";
import {
  Activity,
  CheckCircle2,
  Clock,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  Layers,
  Lock,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
  Zap,
} from "lucide-react";
import { SyncStatus } from "@/components/SurfaceChrome";
import {
  ACCELERATOR_SPECS,
  COLAB_GITHUB_NOTEBOOK_URL,
  COMPUTE_ACCELERATORS,
  COMPUTE_ANTI_CORRUPTION_NOTICE,
  COMPUTE_RUNTIME_KINDS,
  COMPUTE_ZERO_CUSTODY_NOTICE,
  DETECTOR_SUITE_LABELS,
  RUNTIME_LABELS,
  type ComputeAccelerator,
  type ComputeNodePublic,
  type ComputePoolOverview,
  type ComputeRuntimeKind,
  type NodeControlAction,
} from "@/lib/domain/compute";
import { Copy } from "./Submit";

interface ComputePoolProps {
  initialOverview: ComputePoolOverview | null;
  unavailable?: boolean | undefined;
}

interface MintedNodeSession {
  node: ComputeNodePublic;
  workerToken: string;
  tokenPrefix: string;
  notebookUrl: string;
  colabSnippet: string;
  cliCommand: string;
}

function stateBadgeClass(state: string): string {
  if (state === "online" || state === "verified" || state === "active") return "compute-pill is-ok";
  if (state === "draining" || state === "leased" || state === "awaiting_verification") return "compute-pill is-warn";
  if (state === "revoked" || state === "disputed" || state === "exhausted") return "compute-pill is-danger";
  return "compute-pill";
}

function formatUtcShort(ts: number | null): string {
  if (!ts) return "Never";
  return new Date(ts).toISOString().slice(11, 19) + " UTC";
}

export function ComputePool({ initialOverview, unavailable = false }: ComputePoolProps) {
  const [overview, setOverview] = useState<ComputePoolOverview | null>(initialOverview);
  const [refreshing, setRefreshing] = useState(false);

  const [donorName, setDonorName] = useState("");
  const [runtimeKind, setRuntimeKind] = useState<ComputeRuntimeKind>("colab-pro");
  const [accelerator, setAccelerator] = useState<ComputeAccelerator>("CPU");
  const [maxConcurrency, setMaxConcurrency] = useState(1);
  const [budgetCapShards, setBudgetCapShards] = useState(20);
  const [budgetCapMinutes, setBudgetCapMinutes] = useState(30);
  const [registering, setRegistering] = useState(false);
  const [formError, setFormError] = useState("");

  const [minted, setMinted] = useState<MintedNodeSession | null>(null);
  const [snippetTab, setSnippetTab] = useState<"colab" | "cli">("colab");
  const [controlBusy, setControlBusy] = useState(false);
  const [controlMessage, setControlMessage] = useState("");

  async function refreshOverview() {
    setRefreshing(true);
    try {
      const res = await fetch("/api/compute", { cache: "no-store" });
      if (res.ok) {
        const next = (await res.json()) as ComputePoolOverview;
        setOverview(next);
      }
    } finally {
      setRefreshing(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setFormError("");
    setControlMessage("");
    setRegistering(true);
    try {
      const payload: Record<string, unknown> = {
        runtimeKind,
        accelerator,
        maxConcurrency,
        budgetCapShards,
        budgetCapMinutes,
      };
      if (donorName.trim().length > 0) {
        payload.donorName = donorName.trim();
      }
      const res = await fetch("/api/compute/nodes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        setFormError(String(data.error || "Unable to create worker key."));
        return;
      }
      setMinted(data as unknown as MintedNodeSession);
      await refreshOverview();
    } catch {
      setFormError("Network error while creating worker key.");
    } finally {
      setRegistering(false);
    }
  }

  async function handleNodeControl(action: NodeControlAction) {
    if (!minted) return;
    setControlBusy(true);
    setControlMessage("");
    try {
      const res = await fetch(`/api/compute/nodes/${encodeURIComponent(minted.node.id)}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${minted.workerToken}`,
        },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json()) as Record<string, unknown>;
      if (!res.ok) {
        setControlMessage(String(data.error || "Unable to update worker state."));
        return;
      }
      const updatedNode = data.node as ComputeNodePublic;
      setMinted({ ...minted, node: updatedNode });
      const released = typeof data.releasedLeases === "number" ? data.releasedLeases : 0;
      setControlMessage(
        action === "revoke"
          ? `Key revoked permanently. Released ${released} active batch(es).`
          : action === "drain"
            ? "Paused: current batch will finish, no new batches will be claimed."
            : "Resumed and ready to claim batches.",
      );
      await refreshOverview();
    } catch {
      setControlMessage("Network error while sending control action.");
    } finally {
      setControlBusy(false);
    }
  }

  const summary = overview?.summary;
  const campaigns = overview?.campaigns ?? [];
  const nodes = overview?.nodes ?? [];
  const leaderboard = overview?.leaderboard ?? [];
  const selectedSpec = ACCELERATOR_SPECS[accelerator];
  const estimatedUnits =
    Math.round(selectedSpec.colabUnitsPerHour * (budgetCapMinutes / 60) * 10) / 10;

  return (
    <div className="compute-page">
      <section className="compute-hero">
        <div className="compute-hero-head">
          <div className="compute-hero-copy">
            <span className="compute-eyebrow">Volunteer Google Colab Compute</span>
            <h1>Help PubBug scan papers with spare Google Colab credits</h1>
            <p className="page-lead">
              Open our public notebook in Google Colab and press <strong>Run all</strong>. No PubBug account, no token copying, and no Google sign-in shared with us. It checks batches of public open-access papers and stops automatically after 30 minutes—or the second you close the tab.
            </p>
          </div>
          <div className="compute-hero-actions">
            <a
              className="cta compute-big-cta"
              href={COLAB_GITHUB_NOTEBOOK_URL}
              target="_blank"
              rel="noreferrer"
            >
              <Zap size={16} aria-hidden="true" />
              Open in Google Colab
              <ExternalLink size={14} aria-hidden="true" />
            </a>
            <button
              type="button"
              className="run"
              onClick={refreshOverview}
              disabled={refreshing}
            >
              <RefreshCw size={14} aria-hidden="true" />
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </div>

        <div className="compute-steps" aria-label="How to contribute in 3 steps">
          <div className="compute-step">
            <span className="compute-step-num">1</span>
            <div>
              <strong>Click “Open in Google Colab”</strong>
              <p>Opens our open-source notebook directly from GitHub—nothing to download or upload.</p>
            </div>
          </div>
          <div className="compute-step">
            <span className="compute-step-num">2</span>
            <div>
              <strong>Press Runtime → Run all (⌘F9 / Ctrl+F9)</strong>
              <p>Connects automatically with no key to paste. Optionally type your name or adjust the 30-minute slider.</p>
            </div>
          </div>
          <div className="compute-step">
            <span className="compute-step-num">3</span>
            <div>
              <strong>Close the tab anytime</strong>
              <p>Stops immediately when you close Colab or hit your time cap, and any unfinished batch returns safely to the queue.</p>
            </div>
          </div>
        </div>

        {unavailable && !overview ? (
          <div className="eyebrow-row" style={{ marginTop: 14, marginBottom: 10 }}>
            <SyncStatus
              state="offline"
              label="Live pool telemetry offline · notebook ready on Google Colab"
            />
          </div>
        ) : null}

        <div className="compute-kpi-grid" aria-label="Live pool telemetry">
          <div className="compute-kpi">
            <span className="compute-kpi-label">Active Colab tabs</span>
            <strong className="compute-kpi-value">{summary ? summary.onlineNodes : "—"}</strong>
            <span className="compute-kpi-sub">
              {summary ? `${summary.throughputMultiplier}x scan speed vs. 1 worker` : "Telemetry offline"}
            </span>
          </div>
          <div className="compute-kpi">
            <span className="compute-kpi-label">Parallel slots</span>
            <strong className="compute-kpi-value">{summary ? summary.effectiveConcurrency : "—"}</strong>
            <span className="compute-kpi-sub">
              {summary ? `${summary.leasedShards} batch(es) running right now` : "Telemetry offline"}
            </span>
          </div>
          <div className="compute-kpi">
            <span className="compute-kpi-label">Batches verified</span>
            <strong className="compute-kpi-value">
              {summary ? `${summary.verifiedShards} / ${summary.totalShards}` : "—"}
            </strong>
            <span className="compute-kpi-sub">
              {summary ? `${summary.awaitingVerificationShards} awaiting 2nd independent check` : "Telemetry offline"}
            </span>
          </div>
          <div className="compute-kpi">
            <span className="compute-kpi-label">Papers screened</span>
            <strong className="compute-kpi-value">{summary ? summary.papersScanned : "—"}</strong>
            <span className="compute-kpi-sub">
              {summary ? `${summary.quorumVerifiedLeads} verified leads · ${summary.totalComputeUnitsEst} est. CU` : "Telemetry offline"}
            </span>
          </div>
        </div>
      </section>

      <section className="compute-panel">
        <div className="compute-panel-head">
          <div>
            <h2>Is this safe for my Google account and Colab credits?</h2>
            <p className="compute-muted">
              Yes. Google Colab credits can’t be transferred between accounts, so your browser runs an open Python notebook inside Google’s normal Colab sandbox with hard limits built in.
            </p>
          </div>
          <span className="compute-pill is-ok">
            <ShieldCheck size={14} aria-hidden="true" />
            Read-only public papers
          </span>
        </div>

        <div className="compute-safety-grid">
          <div className="compute-safety-card">
            <Lock size={17} aria-hidden="true" />
            <h3>No Google sign-in or Drive access</h3>
            <p>
              PubBug never asks for your Google login, OAuth token, or billing info. The notebook never mounts Google Drive and cannot read any personal files.
            </p>
          </div>
          <div className="compute-safety-card">
            <Clock size={17} aria-hidden="true" />
            <h3>Hard 30-minute auto-stop</h3>
            <p>
              Stops automatically after 30 minutes (or your slider limit) so you can’t burn credits overnight. Text sweeps work on <strong>Free Colab CPU (~0.1 CU/hr)</strong>—no need to spend paid A100 credits unless you want to.
            </p>
          </div>
          <div className="compute-safety-card">
            <Eye size={17} aria-hidden="true" />
            <h3>Every line visible before you click Run</h3>
            <p>
              The full Python script is embedded directly inside the GitHub-hosted notebook—no hidden remote downloads. Read every line in Colab before pressing Run.
            </p>
          </div>
          <div className="compute-safety-card">
            <CheckCircle2 size={17} aria-hidden="true" />
            <h3>2-worker verification, zero auto-publishing</h3>
            <p>
              Colab workers only screen public open-access papers (Europe PMC &amp; Crossref) and emit <code>unverified_lead</code> candidates that require 2 independent workers plus human review.
            </p>
          </div>
        </div>
      </section>

      <section className="compute-panel">
        <div className="compute-panel-head">
          <div>
            <h2>Active open-access paper sweeps</h2>
            <p className="compute-muted">
              Your Colab tab automatically picks an open batch from these sweeps. Each batch is checked independently by two different contributors before any lead enters human triage.
            </p>
          </div>
          <span className="compute-pill">
            <Layers size={14} aria-hidden="true" />
            {campaigns.length} active sweeps
          </span>
        </div>

        <div className="compute-campaigns">
          {campaigns.map((c) => {
            const total = Math.max(1, c.totalShards);
            const verifiedPct = Math.round((c.verifiedShards / total) * 100);
            const awaitingPct = Math.round((c.awaitingVerificationShards / total) * 100);
            const leasedPct = Math.round((c.leasedShards / total) * 100);
            return (
              <article key={c.id} className="compute-campaign-card">
                <div className="compute-campaign-top">
                  <div>
                    <div className="compute-campaign-meta">
                      <span className={stateBadgeClass(c.status)}>{c.status}</span>
                      <span className="compute-pill">{DETECTOR_SUITE_LABELS[c.detectorSuite]}</span>
                      <span className="compute-pill">{c.requiredQuorum}-worker check</span>
                    </div>
                    <h3>{c.title}</h3>
                    <p className="compute-muted">{c.description}</p>
                  </div>
                  <div className="compute-campaign-stats">
                    <strong>
                      {c.verifiedShards}/{c.totalShards} batches
                    </strong>
                    <span>{c.papersScanned} papers screened</span>
                    <span>{c.quorumLeads} verified leads</span>
                  </div>
                </div>

                <div
                  className="compute-progress"
                  role="progressbar"
                  aria-valuenow={verifiedPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`${c.title} completion`}
                >
                  <span className="compute-bar-ok" style={{ width: `${verifiedPct}%` }} />
                  <span className="compute-bar-await" style={{ width: `${awaitingPct}%` }} />
                  <span className="compute-bar-leased" style={{ width: `${leasedPct}%` }} />
                </div>

                <div className="compute-campaign-foot">
                  <span>Source: {c.targetCorpus}</span>
                  <span>
                    Waiting: {c.pendingShards} · Running: {c.leasedShards} · Needs 2nd check: {c.awaitingVerificationShards}
                  </span>
                  <a
                    href={COLAB_GITHUB_NOTEBOOK_URL}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Help scan in Colab ↗
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <div className="compute-two-col">
        <section className="compute-panel">
          <div className="compute-panel-head">
            <div>
              <h2>Contributors leaderboard</h2>
              <p className="compute-muted">
                Counts completed batches and papers screened equally—whether or not any issue is found—so there’s zero incentive to inflate flags.
              </p>
            </div>
          </div>

          {leaderboard.length === 0 ? (
            <p className="compute-empty">
              No completed batches yet. Open the notebook in Google Colab above to be the first contributor.
            </p>
          ) : (
            <div className="compute-table-wrap">
              <table className="compute-table">
                <thead>
                  <tr>
                    <th>Contributor</th>
                    <th>Hardware</th>
                    <th>Batches</th>
                    <th>Papers</th>
                    <th>Est. CU</th>
                  </tr>
                </thead>
                <tbody>
                  {leaderboard.map((row) => (
                    <tr key={row.donorKey}>
                      <td>
                        <strong>{row.donorName}</strong>
                        <span className="compute-table-sub">
                          {row.activeNodes} active / {row.nodeCount} session(s)
                        </span>
                      </td>
                      <td>{row.accelerators.join(", ")}</td>
                      <td>{row.shardsCompleted}</td>
                      <td>{row.papersScanned}</td>
                      <td>{row.computeUnitsEst}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="compute-panel">
          <div className="compute-panel-head">
            <div>
              <h2>Live connected Colab sessions</h2>
              <p className="compute-muted">
                Only shows sessions that have actually connected and sent a heartbeat. Closed tabs clear automatically after 3 minutes.
              </p>
            </div>
            <Activity size={16} aria-hidden="true" />
          </div>

          {nodes.length === 0 ? (
            <p className="compute-empty">
              No Colab tabs connected right now. Click “Open in Google Colab” above to start one.
            </p>
          ) : (
            <ul className="compute-node-list">
              {nodes.slice(0, 12).map((n) => (
                <li key={n.id} className="compute-node-item">
                  <div>
                    <strong>{n.donorName}</strong>{" "}
                    <span className={stateBadgeClass(n.state)}>{n.state}</span>
                    <div className="compute-table-sub">
                      {RUNTIME_LABELS[n.runtimeKind]} · {n.accelerator} · {n.maxConcurrency} slot(s)
                    </div>
                  </div>
                  <div className="compute-node-right">
                    <span>{n.shardsCompleted} batches</span>
                    <span className="compute-table-sub">Seen {formatUtcShort(n.lastHeartbeatAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <details className="compute-details">
        <summary>
          <span>Advanced: headless CLI, <code>colab-job</code>, or persistent worker key</span>
          <span className="compute-muted">Optional — normal Colab users don’t need this</span>
        </summary>
        <div className="compute-details-body">
          <p className="compute-muted">
            Running unattended servers, <code>colab-job</code>, or want remote Drain / Revoke controls? Create a persistent worker key below, or download a preconfigured <code>.ipynb</code>.
          </p>

          <form className="compute-form" onSubmit={handleRegister}>
            <div className="compute-form-grid">
              <label className="compute-field">
                <span>Display name (optional)</span>
                <input
                  type="text"
                  value={donorName}
                  onChange={(e) => setDonorName(e.target.value)}
                  placeholder="e.g. lab-workstation"
                  maxLength={48}
                />
              </label>

              <label className="compute-field">
                <span>Runtime</span>
                <select
                  value={runtimeKind}
                  onChange={(e) => setRuntimeKind(e.target.value as ComputeRuntimeKind)}
                >
                  {COMPUTE_RUNTIME_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {RUNTIME_LABELS[kind]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="compute-field">
                <span>Accelerator</span>
                <select
                  value={accelerator}
                  onChange={(e) => setAccelerator(e.target.value as ComputeAccelerator)}
                >
                  {COMPUTE_ACCELERATORS.map((acc) => (
                    <option key={acc} value={acc}>
                      {ACCELERATOR_SPECS[acc].label} ({ACCELERATOR_SPECS[acc].colabUnitsPerHour} CU/hr)
                    </option>
                  ))}
                </select>
              </label>

              <label className="compute-field">
                <span>Parallel slots (1-4)</span>
                <input
                  type="number"
                  min={1}
                  max={4}
                  value={maxConcurrency}
                  onChange={(e) => setMaxConcurrency(Number(e.target.value) || 1)}
                />
              </label>

              <label className="compute-field">
                <span>Max batches</span>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={budgetCapShards}
                  onChange={(e) => setBudgetCapShards(Number(e.target.value) || 20)}
                />
              </label>

              <label className="compute-field">
                <span>Max minutes</span>
                <input
                  type="number"
                  min={5}
                  max={1440}
                  value={budgetCapMinutes}
                  onChange={(e) => setBudgetCapMinutes(Number(e.target.value) || 30)}
                />
              </label>
            </div>

            <div className="compute-form-footer">
              <p className="compute-estimate">
                Estimated ceiling: <strong>~{estimatedUnits} Colab CU</strong> ({selectedSpec.colabUnitsPerHour} CU/hr on {selectedSpec.label}).
              </p>
              <div className="compute-hero-actions">
                <a
                  className="button secondary"
                  href="/api/compute/notebook"
                  download="PubBug_Colab_Compute_Donor.ipynb"
                >
                  <Download size={15} aria-hidden="true" />
                  Download .ipynb
                </a>
                <button type="submit" className="button primary" disabled={registering}>
                  <Cpu size={16} aria-hidden="true" />
                  {registering ? "Creating key…" : "Create persistent key"}
                </button>
              </div>
            </div>

            {formError ? <p className="compute-error">{formError}</p> : null}
          </form>

          {minted ? (
            <div className="compute-minted">
              <div className="compute-minted-head">
                <div>
                  <strong>Key ready: {minted.node.id}</strong>{" "}
                  <span className={stateBadgeClass(minted.node.state)}>{minted.node.state}</span>
                  <p className="compute-muted">
                    Shown once. PubBug stores only its SHA-256 hash.
                  </p>
                </div>
              </div>

              <div className="compute-token-row">
                <code>{minted.workerToken}</code>
                <Copy value={minted.workerToken} label="Copy key" />
              </div>

              <div className="compute-tabs" role="tablist" aria-label="Headless launch options">
                <button
                  type="button"
                  role="tab"
                  aria-selected={snippetTab === "colab"}
                  className={snippetTab === "colab" ? "compute-tab is-active" : "compute-tab"}
                  onClick={() => setSnippetTab("colab")}
                >
                  <Zap size={14} aria-hidden="true" />
                  Colab Cell
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={snippetTab === "cli"}
                  className={snippetTab === "cli" ? "compute-tab is-active" : "compute-tab"}
                  onClick={() => setSnippetTab("cli")}
                >
                  <Terminal size={14} aria-hidden="true" />
                  CLI / colab-job
                </button>
              </div>

              <div className="compute-code-box">
                <pre>
                  <code>{snippetTab === "colab" ? minted.colabSnippet : minted.cliCommand}</code>
                </pre>
                <div className="compute-code-copy">
                  <Copy
                    value={snippetTab === "colab" ? minted.colabSnippet : minted.cliCommand}
                    label="Copy command"
                  />
                </div>
              </div>

              <div className="compute-control-bar">
                <span>Remote controls:</span>
                <button
                  type="button"
                  className="button ghost"
                  disabled={controlBusy || minted.node.state === "revoked"}
                  onClick={() => handleNodeControl("drain")}
                >
                  <PauseCircle size={15} aria-hidden="true" />
                  Pause (Drain)
                </button>
                <button
                  type="button"
                  className="button ghost"
                  disabled={controlBusy || minted.node.state === "revoked"}
                  onClick={() => handleNodeControl("resume")}
                >
                  <PlayCircle size={15} aria-hidden="true" />
                  Resume
                </button>
                <button
                  type="button"
                  className="button ghost danger"
                  disabled={controlBusy || minted.node.state === "revoked"}
                  onClick={() => handleNodeControl("revoke")}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  Revoke key
                </button>
                {controlMessage ? <span className="compute-muted">{controlMessage}</span> : null}
              </div>
            </div>
          ) : null}
        </div>
      </details>

      <details className="compute-details">
        <summary>
          <span>For engineers: Domain-Driven Design &amp; TLC-verified formal statechart</span>
          <span className="compute-pill is-ok">148,132 states · 0 errors</span>
        </summary>
        <div className="compute-details-body">
          <div className="compute-invariants">
            <div className="compute-invariant-card">
              <h3>Anti-Corruption Boundary</h3>
              <p>{overview?.antiCorruptionNotice ?? COMPUTE_ANTI_CORRUPTION_NOTICE}</p>
            </div>
            <div className="compute-invariant-card">
              <h3>Zero Google Credential Custody</h3>
              <p>{overview?.zeroCustodyNotice ?? COMPUTE_ZERO_CUSTODY_NOTICE}</p>
            </div>
            <div className="compute-invariant-card">
              <h3>Fencing Epochs &amp; Quorum</h3>
              <p>
                Each lease increments a monotonic <code>leaseEpoch</code>. Stale workers returning after a disconnect are rejected with HTTP 409, and <code>UNIQUE(shard_id, node_id)</code> enforces distinct-worker corroboration before a shard enters <code>verified</code> (verified in <code>docs/formal/ComputePool.tla</code>).
              </p>
            </div>
          </div>

          <div className="compute-statechart-grid">
            <div className="compute-statechart-box">
              <h3>ComputeNode Lifecycle</h3>
              <div className="compute-flow">
                <span className="compute-node-pill">registered</span>
                <span className="compute-arrow">→ heartbeat →</span>
                <span className="compute-node-pill is-ok">online</span>
                <span className="compute-arrow">⇄ drain / resume ⇄</span>
                <span className="compute-node-pill is-warn">draining</span>
                <span className="compute-arrow">→ TTL expiry →</span>
                <span className="compute-node-pill">offline</span>
                <span className="compute-arrow">→ revoke →</span>
                <span className="compute-node-pill is-danger">revoked</span>
              </div>
            </div>
            <div className="compute-statechart-box">
              <h3>ScanShard Lifecycle</h3>
              <div className="compute-flow">
                <span className="compute-node-pill">pending</span>
                <span className="compute-arrow">→ claim (epoch++) →</span>
                <span className="compute-node-pill is-warn">leased</span>
                <span className="compute-arrow">→ 1st submit →</span>
                <span className="compute-node-pill is-warn">awaiting_verification</span>
                <span className="compute-arrow">→ 2nd distinct worker →</span>
                <span className="compute-node-pill is-ok">verified</span>
                <span className="compute-arrow">| conflict →</span>
                <span className="compute-node-pill is-danger">disputed</span>
                <span className="compute-arrow">| max attempts →</span>
                <span className="compute-node-pill is-danger">exhausted</span>
              </div>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
}
