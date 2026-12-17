"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  CreditCard,
  Download,
  KeyRound,
  Plug,
  ShieldCheck,
  Sparkles,
  Terminal,
} from "lucide-react";
import {
  BYOK_PROVIDERS,
  loadByokConfigs,
  runByokStream,
  saveByokConfig,
  type ByokConfig,
  type ByokProvider,
} from "@/lib/byok";
import {
  CREDIT_PACKS,
  SUPER_VALIDATOR_SYSTEM_PROMPT,
  buildSinglePromptForExternalAgent,
  buildSuperValidatorChallengePrompt,
  buildSuperValidatorPass1Prompt,
  formatSuperValidationMarkdown,
  parseDeepAuditJson,
  type CreditPackId,
  type DeepAuditResult,
  type SuperValidationInput,
} from "@/lib/validator";

interface CreditsSnapshot {
  handle: string | null;
  balance: number;
  tokenBalance: number;
  tokenValid: boolean;
  capabilities: {
    stripeEnabled: boolean;
    hostedRunEnabled: boolean;
    hostedModel: string | null;
    voucherEnabled: boolean;
  };
}

const SHOT_TOKEN_KEY = "pubbug-validator-shot-token";

export function DeepAuditRunner({
  input,
  studioHref,
}: {
  input: SuperValidationInput;
  studioHref: string;
}) {
  const [credits, setCredits] = useState<CreditsSnapshot | null>(null);
  const [shotToken, setShotToken] = useState("");
  const [voucherCode, setVoucherCode] = useState("");
  const [voucherMsg, setVoucherMsg] = useState("");
  const [hostedBusy, setHostedBusy] = useState(false);
  const [hostedError, setHostedError] = useState("");
  const [checkoutBusy, setCheckoutBusy] = useState<CreditPackId | null>(null);
  const [checkoutNotice, setCheckoutNotice] = useState("");

  const [byokConfigs, setByokConfigs] = useState<Partial<Record<ByokProvider, ByokConfig>>>({});
  const [byokProvider, setByokProvider] = useState<ByokProvider>("openai");
  const [byokKey, setByokKey] = useState("");
  const [byokModel, setByokModel] = useState("gpt-5.4");
  const [byokBaseUrl, setByokBaseUrl] = useState("");
  const [byokBusy, setByokBusy] = useState(false);
  const [byokStage, setByokStage] = useState("");
  const [byokError, setByokError] = useState("");

  const [deepResult, setDeepResult] = useState<DeepAuditResult | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);

  const refreshCredits = useCallback(async (tokenOverride?: string) => {
    const tok = tokenOverride !== undefined ? tokenOverride : shotToken;
    try {
      const qs = tok.trim() ? `?token=${encodeURIComponent(tok.trim())}` : "";
      const res = await fetch(`/api/credits${qs}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as CreditsSnapshot;
      setCredits(data);
    } catch {}
  }, [shotToken]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const savedConfigs = loadByokConfigs();
      setByokConfigs(savedConfigs);
      const activeProvider =
        BYOK_PROVIDERS.find((p) => savedConfigs[p.id]?.apiKey)?.id || "openai";
      setByokProvider(activeProvider);
      const cfg = savedConfigs[activeProvider];
      const meta = BYOK_PROVIDERS.find((p) => p.id === activeProvider) ?? BYOK_PROVIDERS[0];
      setByokKey(cfg?.apiKey || "");
      setByokModel(cfg?.model || meta?.defaultModel || "gpt-5.4");
      setByokBaseUrl(cfg?.baseUrl || meta?.defaultBaseUrl || "");

      let storedTok = "";
      try {
        storedTok = localStorage.getItem(SHOT_TOKEN_KEY) || "";
      } catch {}
      if (storedTok) setShotToken(storedTok);
      void refreshCredits(storedTok);
    }, 0);
    return () => clearTimeout(timer);
  }, [refreshCredits]);

  function switchByokProvider(next: ByokProvider) {
    setByokProvider(next);
    const saved = byokConfigs[next];
    const meta = BYOK_PROVIDERS.find((p) => p.id === next) ?? BYOK_PROVIDERS[0];
    setByokKey(saved?.apiKey || "");
    setByokModel(saved?.model || meta?.defaultModel || "");
    setByokBaseUrl(saved?.baseUrl || meta?.defaultBaseUrl || "");
    setByokError("");
  }

  async function startCheckout(packId: CreditPackId) {
    setCheckoutBusy(packId);
    setCheckoutNotice("");
    setHostedError("");
    try {
      const res = await fetch("/api/credits/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ packId, returnPath: "/validate" }),
      });
      const data = (await res.json()) as { checkoutUrl?: string; error?: string };
      if (!res.ok || !data.checkoutUrl) {
        setCheckoutNotice(
          data.error ||
            "Hosted checkout is not enabled on this deployment yet. Connect your own agent or API key right beside this panel for free.",
        );
        return;
      }
      window.location.assign(data.checkoutUrl);
    } catch {
      setCheckoutNotice("Could not reach checkout endpoint. Try connecting your own agent for free.");
    } finally {
      setCheckoutBusy(null);
    }
  }

  async function redeemVoucher() {
    if (!voucherCode.trim()) return;
    setVoucherMsg("");
    setHostedError("");
    try {
      const res = await fetch("/api/credits", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: voucherCode.trim() }),
      });
      const data = (await res.json()) as {
        redeemed?: boolean;
        duplicate?: boolean;
        creditsAdded?: number;
        shotToken?: string;
        error?: string;
      };
      if (!res.ok) {
        setVoucherMsg(data.error || "Code not accepted.");
        return;
      }
      if (data.shotToken) {
        setShotToken(data.shotToken);
        try {
          localStorage.setItem(SHOT_TOKEN_KEY, data.shotToken);
        } catch {}
        setVoucherMsg(`Added ${data.creditsAdded || 1} credit(s) to a local shot token.`);
        await refreshCredits(data.shotToken);
      } else if (data.duplicate) {
        setVoucherMsg("This credit code was already redeemed on your account.");
      } else {
        setVoucherMsg(`Added ${data.creditsAdded || 1} credit(s) to your account.`);
        await refreshCredits();
      }
      setVoucherCode("");
    } catch {
      setVoucherMsg("Could not redeem code right now.");
    }
  }

  async function runHostedDeepAudit() {
    setHostedBusy(true);
    setHostedError("");
    try {
      const res = await fetch("/api/validate/deep", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          mode: input.mode,
          title: input.title,
          ...(input.identifier ? { identifier: input.identifier } : {}),
          sourceText: input.sourceText.slice(0, 58000),
          deterministicSummary: input.deterministicSummary.slice(0, 14000),
          ...(shotToken.trim() ? { shotToken: shotToken.trim() } : {}),
        }),
      });
      const data = (await res.json()) as {
        result?: DeepAuditResult;
        error?: string;
      };
      if (!res.ok || !data.result) {
        setHostedError(data.error || "Hosted deep audit failed.");
        return;
      }
      setDeepResult(data.result);
      await refreshCredits();
    } catch {
      setHostedError("Network error running hosted deep audit.");
    } finally {
      setHostedBusy(false);
    }
  }

  async function runByokDeepAudit() {
    const meta = BYOK_PROVIDERS.find((p) => p.id === byokProvider) ?? BYOK_PROVIDERS[0];
    if (meta?.requiresKey && !byokKey.trim()) {
      setByokError(`Paste your ${meta.label} key first (stays strictly in your browser).`);
      return;
    }
    const cfg: ByokConfig = {
      provider: byokProvider,
      apiKey: byokKey.trim(),
      model: byokModel.trim() || meta?.defaultModel || "gpt-5.4",
      ...(byokBaseUrl.trim() ? { baseUrl: byokBaseUrl.trim() } : {}),
      persist: false,
    };
    saveByokConfig(cfg);
    setByokConfigs((prev) => ({ ...prev, [byokProvider]: cfg }));

    setByokBusy(true);
    setByokError("");
    setByokStage("Pass 1/2: Running full forensic, statistical & logical audit…");
    try {
      const pass1Prompt = `${SUPER_VALIDATOR_SYSTEM_PROMPT}\n\n${buildSuperValidatorPass1Prompt(input)}`;
      const pass1Text = await runByokStream(cfg, pass1Prompt, {
        onProgress: (m) => setByokStage(`Pass 1/2: ${m}`),
        onDelta: () => {},
      });
      setByokStage("Pass 2/2: Running hostile Overturn & anti-false-positive challenge…");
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

  const totalCredits = (credits?.balance || 0) + (credits?.tokenBalance || 0);
  const currentByokMeta =
    BYOK_PROVIDERS.find((p) => p.id === byokProvider) ?? BYOK_PROVIDERS[0];

  return (
    <div className="sv-deep-wrap">
      <div className="sv-deep-head">
        <div>
          <span className="pill pill-verified">2-Pass Deep AI Super Validator</span>
          <h3>Go beyond deterministic checks: logical contradictions, design flaws &amp; Overturn Challenge</h3>
          <p>
            Run our full 2-pass adversarial audit (Pass 1 forensic &amp; logical hunt + Pass 2 hostile anti-false-positive challenge). Let PubBug run it for you per shot/credits, or connect your own agent for free.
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
        <section className="card sv-exec-card" aria-label="Managed hosted validation">
          <div className="sv-exec-top">
            <span className="pill">
              <CreditCard size={13} /> We run it for you
            </span>
            <span className="sv-balance-badge">
              {totalCredits} credit{totalCredits === 1 ? "" : "s"} available
            </span>
          </div>
          <h4>Pay per shot or use PubBug credits</h4>
          <p className="sv-muted">
            Zero setup. PubBug runs the full 2-pass audit + Overturn Challenge on frontier models and refunds your credit automatically if an upstream call fails.
          </p>

          <div className="sv-pack-grid">
            {CREDIT_PACKS.map((pack) => (
              <button
                key={pack.id}
                type="button"
                disabled={checkoutBusy !== null}
                className={pack.highlighted ? "sv-pack sv-pack-featured" : "sv-pack"}
                onClick={() => void startCheckout(pack.id)}
              >
                <div className="sv-pack-row">
                  <strong>{pack.name}</strong>
                  <span className="sv-pack-price">${pack.priceUsd}</span>
                </div>
                <small>
                  {pack.credits} credit{pack.credits === 1 ? "" : "s"} · {pack.perShotLabel}
                </small>
                <small className="sv-pack-desc">
                  {checkoutBusy === pack.id ? "Opening checkout…" : pack.bestFor}
                </small>
              </button>
            ))}
          </div>

          <div className="sv-hosted-actions">
            <button
              type="button"
              disabled={hostedBusy || !credits?.capabilities.hostedRunEnabled || totalCredits < 1}
              onClick={() => void runHostedDeepAudit()}
            >
              <Sparkles size={14} />
              {hostedBusy
                ? "Running 2-pass hosted audit…"
                : "Run hosted 2-pass audit (1 credit)"}
            </button>
            {credits?.capabilities.hostedModel && (
              <small>Model: {credits.capabilities.hostedModel}</small>
            )}
          </div>

          <details className="sv-token-box">
            <summary>Have a shot token or credit code?</summary>
            <div className="sv-inline-row">
              <input
                type="text"
                placeholder="Paste pb_shot_... token"
                value={shotToken}
                onChange={(e) => {
                  const val = e.target.value;
                  setShotToken(val);
                  try {
                    localStorage.setItem(SHOT_TOKEN_KEY, val);
                  } catch {}
                }}
              />
              <button type="button" className="run" onClick={() => void refreshCredits()}>
                Check token
              </button>
            </div>
            <div className="sv-inline-row">
              <input
                type="text"
                placeholder="Redeem credit code"
                value={voucherCode}
                onChange={(e) => setVoucherCode(e.target.value)}
              />
              <button type="button" className="run" onClick={() => void redeemVoucher()}>
                Redeem
              </button>
            </div>
            {voucherMsg && <small role="status">{voucherMsg}</small>}
          </details>

          {checkoutNotice && <p className="notice">{checkoutNotice}</p>}
          {hostedError && <p role="alert">{hostedError}</p>}
          {credits && !credits.capabilities.hostedRunEnabled && (
            <small className="sv-muted">
              Hosted billing &amp; server models are ready to activate. Use the free “Connect your own agent” panel on the right right now with zero markup.
            </small>
          )}
        </section>

        <section className="card sv-exec-card" aria-label="Connect your own agent">
          <div className="sv-exec-top">
            <span className="pill pill-verified">
              <Plug size={13} /> Free forever
            </span>
            <span className="sv-balance-badge">0 PubBug markup</span>
          </div>
          <h4>Connect your own AI agent or API key</h4>
          <p className="sv-muted">
            Run the exact same 2-pass Super Validator directly from your browser using your own API key (never touches PubBug servers), MCP agent, or local CLI.
          </p>

          <div className="sv-byok-box">
            <div className="sv-byok-row">
              <label>
                Provider
                <select
                  value={byokProvider}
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
                  value={byokModel}
                  onChange={(e) => setByokModel(e.target.value)}
                  placeholder={currentByokMeta?.defaultModel}
                />
              </label>
            </div>
            <label>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <KeyRound size={13} /> {currentByokMeta?.label} key (browser-only)
              </span>
              <input
                type="password"
                autoComplete="off"
                value={byokKey}
                onChange={(e) => setByokKey(e.target.value)}
                placeholder={currentByokMeta?.keyPlaceholder || "API key"}
              />
            </label>
            {byokProvider === "custom" && (
              <label>
                OpenAI-compatible base URL
                <input
                  type="url"
                  value={byokBaseUrl}
                  onChange={(e) => setByokBaseUrl(e.target.value)}
                  placeholder="http://127.0.0.1:11434/v1"
                />
              </label>
            )}
            <div className="actions">
              <button
                type="button"
                disabled={byokBusy}
                onClick={() => void runByokDeepAudit()}
              >
                <Sparkles size={14} />
                {byokBusy ? "Running 2-pass BYOK audit…" : "Run 2-pass audit with my key"}
              </button>
            </div>
            {byokStage && <small role="status">{byokStage}</small>}
            {byokError && <p role="alert">{byokError}</p>}
          </div>

          <div className="sv-agent-shortcuts">
            <button type="button" className="run" onClick={copyExternalPrompt}>
              {copiedPrompt ? <Check size={14} /> : <Copy size={14} />}
              {copiedPrompt ? "Copied full prompt" : "Copy grounded prompt for ChatGPT / Claude"}
            </button>
            <button type="button" className="run" onClick={copyMcpCommand}>
              {copiedMcp ? <Check size={14} /> : <Terminal size={14} />}
              {copiedMcp ? "Copied MCP command" : "Copy Claude / Codex MCP command"}
            </button>
            <div className="sv-agent-links">
              <a href={studioHref}>Open in Audit Studio →</a>
              <a href="/agents">All MCP &amp; CLI setups →</a>
            </div>
          </div>
        </section>
      </div>

      {deepResult && (
        <section className="card sv-deep-result" aria-label="2-pass deep AI audit verdict">
          <div className="sv-exec-top">
            <span className="pill pill-verified">
              <ShieldCheck size={13} /> Overturn-Challenged Deep Audit · {deepResult.model}
            </span>
            <small>
              {deepResult.findings.filter((f) => f.verdict !== "DROPPED_BENIGN").length} surviving ·{" "}
              {deepResult.droppedCount} benign dropped
            </small>
          </div>
          <h4>Executive verdict</h4>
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
                          ? "Survives Overturn Challenge"
                          : "Needs source check"}
                      </span>
                      <span>{f.location}</span>
                    </div>
                    <h5>{f.headline}</h5>
                    {f.exactQuote && <blockquote>{f.exactQuote}</blockquote>}
                    {f.recomputation && (
                      <p>
                        <strong>Recomputation / Logic:</strong> {f.recomputation}
                      </p>
                    )}
                    {f.benignAlternativeTested && (
                      <p>
                        <strong>Benign alternative tested:</strong> {f.benignAlternativeTested}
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
              No candidate discrepancies survived the Pass 2 hostile Overturn Challenge in the provided text.
            </p>
          )}

          <small className="sv-muted">
            <strong>Coverage limits:</strong> {deepResult.coverageLimits}
          </small>

          <details className="sv-token-box">
            <summary>Inspect raw Pass 1 &amp; Pass 2 transcripts</summary>
            <pre className="sv-pre">{deepResult.rawPass1}</pre>
            <pre className="sv-pre">{deepResult.rawPass2}</pre>
          </details>
        </section>
      )}
    </div>
  );
}
