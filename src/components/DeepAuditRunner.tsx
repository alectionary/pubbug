"use client";

import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Terminal,
} from "lucide-react";
import {
  BYOK_PROVIDERS,
  loadByokConfigs,
  runByokStream,
  type ByokConfig,
  type ByokProvider,
} from "@/lib/byok";
import {
  SUPER_VALIDATOR_SYSTEM_PROMPT,
  buildSinglePromptForExternalAgent,
  buildSuperValidatorChallengePrompt,
  buildSuperValidatorPass1Prompt,
  formatSuperValidationMarkdown,
  parseDeepAuditJson,
  type DeepAuditResult,
  type SuperValidationInput,
} from "@/lib/validator";

export function DeepAuditRunner({
  input,
  studioHref,
}: {
  input: SuperValidationInput;
  studioHref: string;
}) {
  const [byokConfigs, setByokConfigs] = useState<Partial<Record<ByokProvider, ByokConfig>>>({});
  const [byokProvider, setByokProvider] = useState<ByokProvider>("openai");
  const [byokKey, setByokKey] = useState("");
  const [byokModel, setByokModel] = useState("gpt-5.4");
  const [byokBaseUrl, setByokBaseUrl] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [byokBusy, setByokBusy] = useState(false);
  const [byokStage, setByokStage] = useState("");
  const [byokError, setByokError] = useState("");

  const [deepResult, setDeepResult] = useState<DeepAuditResult | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      const savedConfigs = loadByokConfigs();
      setByokConfigs(savedConfigs);
      const activeProvider =
        BYOK_PROVIDERS.find((p) => savedConfigs[p.id])?.id || "openai";
      setByokProvider(activeProvider);
      const cfg = savedConfigs[activeProvider];
      const meta = BYOK_PROVIDERS.find((p) => p.id === activeProvider) ?? BYOK_PROVIDERS[0];
      setByokKey(cfg?.apiKey || "");
      setByokModel(cfg?.model || meta?.defaultModel || "gpt-5.4");
      setByokBaseUrl(cfg?.baseUrl || meta?.defaultBaseUrl || "");
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  function switchByokProvider(next: ByokProvider) {
    setConfirmed(false);
    setByokProvider(next);
    const saved = byokConfigs[next];
    const meta = BYOK_PROVIDERS.find((p) => p.id === next) ?? BYOK_PROVIDERS[0];
    setByokKey(saved?.apiKey || "");
    setByokModel(saved?.model || meta?.defaultModel || "");
    setByokBaseUrl(saved?.baseUrl || meta?.defaultBaseUrl || "");
    setByokError("");
  }

  async function runByokDeepAudit() {
    const meta = BYOK_PROVIDERS.find((p) => p.id === byokProvider) ?? BYOK_PROVIDERS[0];
    if (meta?.requiresKey && !byokKey.trim()) {
      setByokError(`Enter your ${meta.label} key first.`);
      return;
    }
    const cfg: ByokConfig = {
      provider: byokProvider,
      apiKey: byokKey.trim(),
      model: byokModel.trim() || meta?.defaultModel || "gpt-5.4",
      ...(byokBaseUrl.trim() ? { baseUrl: byokBaseUrl.trim() } : {}),
      persist: false,
    };
    if (!confirmed || byokBusy) return;
    setConfirmed(false);
    setDeepResult(null);
    setByokBusy(true);
    setByokError("");
    setByokStage("Pass 1/2: Looking for statistical and logical discrepancies…");
    try {
      const pass1Prompt = `${SUPER_VALIDATOR_SYSTEM_PROMPT}\n\n${buildSuperValidatorPass1Prompt(input)}`;
      const pass1Text = await runByokStream(cfg, pass1Prompt, {
        onProgress: (m) => setByokStage(`Pass 1/2: ${m}`),
        onDelta: () => {},
      });
      setByokStage("Checking alternative explanations…");
      const pass2Prompt = `${SUPER_VALIDATOR_SYSTEM_PROMPT}\n\n${buildSuperValidatorChallengePrompt(input, pass1Text)}`;
      const pass2Text = await runByokStream(cfg, pass2Prompt, {
        onProgress: (m) => setByokStage(`Pass 2/2: ${m}`),
        onDelta: () => {},
      });
      setDeepResult(
        parseDeepAuditJson(pass2Text, {
          mode: input.mode,
          model: `${meta?.shortLabel || byokProvider} · ${cfg.model} (BYOK)`,
          rawPass1: pass1Text,
        }),
      );
      setByokStage("");
    } catch (e) {
      setByokError(
        e instanceof Error ? e.message : "Could not complete browser API audit.",
      );
      setByokStage("");
    } finally {
      setByokBusy(false);
    }
  }

  function copyExternalPrompt() {
    const text = buildSinglePromptForExternalAgent(input);
    void navigator.clipboard?.writeText(text);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2000);
  }

  function copyMcpCommand() {
    void navigator.clipboard?.writeText(
      "claude mcp add --transport http pubbug https://pubbug.org/api/mcp",
    );
    setCopiedMcp(true);
    setTimeout(() => setCopiedMcp(false), 2000);
  }

  function copyMarkdownReport() {
    const md = formatSuperValidationMarkdown({
      title: input.title,
      mode: input.mode,
      deterministicSummary: input.deterministicSummary,
      deepResult,
    });
    void navigator.clipboard?.writeText(md);
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 2000);
  }

  function downloadJsonReport() {
    const payload = {
      target: input.title,
      identifier: input.identifier || null,
      mode: input.mode,
      deterministicSummary: input.deterministicSummary,
      deepAudit: deepResult,
      exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2) + "\n"], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "pubbug-super-validation.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const currentByokMeta =
    BYOK_PROVIDERS.find((p) => p.id === byokProvider) ?? BYOK_PROVIDERS[0];

  return (
    <div className="sv-deep-wrap">
      <div className="sv-deep-head">
        <div>
          <h3>Review the evidence with AI</h3>
          <p>
            The first review looks for discrepancies. The same model then checks for other explanations.
          </p>
        </div>
        <div className="actions">
          <button type="button" className="run" onClick={copyMarkdownReport}>
            {copiedMd ? <Check size={14} /> : <Copy size={14} />}
            {copiedMd ? "Copied Markdown" : "Copy report"}
          </button>
          <button type="button" className="run" onClick={downloadJsonReport}>
            <Download size={14} /> Export JSON
          </button>
        </div>
      </div>

      <div className="sv-exec-grid">
        <section className="card sv-exec-card" aria-label="Connect your own agent">
          <h4>Use your own agent</h4>
          <p className="sv-muted">
            Copy the source and review instructions into your agent. Ask it to check the evidence and challenge each finding. Only share material you have permission to send.
          </p>
          <div className="sv-agent-shortcuts">
            <button type="button" className="run" onClick={copyExternalPrompt}>
              {copiedPrompt ? <Check size={14} /> : <Copy size={14} />}
              {copiedPrompt ? "Copied prompt" : "Copy source and review instructions"}
            </button>
            {input.mode !== "draft" && <button type="button" className="run" onClick={copyMcpCommand}>
              {copiedMcp ? <Check size={14} /> : <Terminal size={14} />}
              {copiedMcp ? "Copied MCP command" : "Copy MCP command"}
            </button>}
            <div className="sv-agent-links">
              <a href={studioHref}>Open in Audit Studio</a>
              <a href={input.mode === "draft" ? "/agents#private-review" : "/agents"}>Install the skill or connect an agent</a>
            </div>
          </div>
        </section>
        <section className="card sv-exec-card" aria-label="Use an API key or local model">
          <h4>Use an API key or local model</h4>
          <p className="sv-muted">
            Your browser sends both requests directly to your provider. Its prices and privacy policy apply. PubBug does not receive your key or publish this review.
          </p>
          <div className="sv-byok-box">
            <div className="sv-byok-row">
              <label>
                Provider
                <select
                  disabled={byokBusy} value={byokProvider}
                  onChange={(e) => switchByokProvider(e.target.value as ByokProvider)}
                >
                  {BYOK_PROVIDERS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Model
                <input
                  type="text"
                  disabled={byokBusy} value={byokModel}
                  onChange={(e) => { setConfirmed(false); setByokModel(e.target.value); }}
                  placeholder={currentByokMeta?.defaultModel}
                />
              </label>
            </div>
            <label>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <KeyRound size={13} /> {currentByokMeta?.requiresKey ? `${currentByokMeta.label} key` : "API key (optional for Ollama)"}
              </span>
              <input
                type="password"
                autoComplete="off"
                disabled={byokBusy} value={byokKey}
                onChange={(e) => { setConfirmed(false); setByokKey(e.target.value); }}
                placeholder={currentByokMeta?.keyPlaceholder || "API key"}
              />
            </label>
            {byokProvider === "custom" && (
              <label>
                OpenAI-compatible base URL
                <input
                  type="url"
                  disabled={byokBusy} value={byokBaseUrl}
                  onChange={(e) => { setConfirmed(false); setByokBaseUrl(e.target.value); }}
                  placeholder="http://127.0.0.1:11434/v1"
                />
              </label>
            )}
            <label className="byok-remember">
              <input type="checkbox" checked={confirmed} disabled={byokBusy} onChange={(e) => setConfirmed(e.target.checked)} />
              <span>I agree to send the source and findings to <strong>{byokProvider === "custom" ? byokBaseUrl.trim() || currentByokMeta?.defaultBaseUrl : currentByokMeta?.label}</strong> ({byokModel.trim() || currentByokMeta?.defaultModel}) for both passes.</span>
            </label>
            <div className="actions">
              <button
                type="button"
                disabled={!confirmed || byokBusy}
                onClick={() => void runByokDeepAudit()}
              >
                {byokBusy ? "Reviewing…" : "Run both reviews"}
              </button>
            </div>
            {byokStage && <small role="status">{byokStage}</small>}
            {byokError && <p role="alert">{byokError}</p>}
          </div>
        </section>
      </div>

      {deepResult && (
        <section className="card sv-deep-result" aria-label="2-pass deep AI audit verdict">
          <div className="sv-exec-top">
            <span className="pill pill-verified">
              {deepResult.model}
            </span>
            <small>
              {deepResult.findings.filter((f) => f.verdict !== "DROPPED_BENIGN").length} surviving ·{" "}
              {deepResult.droppedCount} benign dropped
            </small>
          </div>
          <h4>Summary</h4>
          <p>{deepResult.executiveSummary}</p>

          {deepResult.findings.filter((f) => f.verdict !== "DROPPED_BENIGN").length > 0 ? (
            <div className="sv-deep-findings">
              {deepResult.findings
                .filter((f) => f.verdict !== "DROPPED_BENIGN")
                .map((f) => (
                  <article key={f.id} className="sv-finding-card">
                    <div className="meta">
                      <span
                        className={
                          f.severity === "CRITICAL"
                            ? "pill pill-challenge"
                            : f.severity === "HIGH"
                              ? "pill"
                              : "pill"
                        }
                      >
                        {f.severity}
                      </span>
                      <span className="pill pill-verified">
                        {f.verdict === "SURVIVES_CHALLENGE"
                          ? "Still needs investigation"
                          : "Needs source check"}
                      </span>
                      <span>{f.location}</span>
                    </div>
                    <h5>{f.headline}</h5>
                    {f.exactQuote && <blockquote>{f.exactQuote}</blockquote>}
                    {f.recomputation && (
                      <p>
                        <strong>Math check:</strong> {f.recomputation}
                      </p>
                    )}
                    {f.benignAlternativeTested && (
                      <p>
                        <strong>Other explanation tested:</strong> {f.benignAlternativeTested}
                      </p>
                    )}
                    {f.whyItMatters && (
                      <p className="sv-muted">
                        <strong>Why it matters:</strong> {f.whyItMatters}
                      </p>
                    )}
                  </article>
                ))}
            </div>
          ) : (
            <p className="notice">
              No unresolved findings were returned. Check the source and coverage limits before relying on this review.
            </p>
          )}

          <small className="sv-muted">
            <strong>Coverage limits:</strong> {deepResult.coverageLimits}
          </small>

          <details className="sv-token-box">
            <summary>Show raw Pass 1 &amp; Pass 2 output</summary>
            <pre className="sv-pre">{deepResult.rawPass1}</pre>
            <pre className="sv-pre">{deepResult.rawPass2}</pre>
          </details>
        </section>
      )}
    </div>
  );
}
