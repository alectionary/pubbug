"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  Coins,
  FileText,
  KeyRound,
  Plug,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
} from "lucide-react";
import { inspect, limit, readPages } from "@/app/notebook/check";
import {
  BYOK_PROVIDERS,
  getByokMeta,
  loadByokConfigs,
  removeByokConfig,
  runByokStream,
  saveByokConfig,
  testByokConnection,
  type ByokConfig,
  type ByokProvider,
} from "@/lib/byok";
import {
  CREDIT_PACKS,
  MANAGED_AUDIT_TIERS,
  tierCreditCost,
  type CreditPackId,
  type ManagedAiCapabilities,
  type ManagedAuditTierId,
  type UnifiedCreditWallet,
} from "@/lib/domain/credits";
import {
  AUDIT_FOCUSES,
  buildPrivateManuscriptPrompt,
  CUSTODY_DESCRIPTIONS,
  exportPrivateReview,
  parsePrivateAiAudit,
  PRIVATE_MANUSCRIPT_AI_CHAR_LIMIT,
  type AuditFocusId,
  type ExecutionLane,
  type PrivateAiAuditResult,
} from "@/lib/domain/private-audit";
import { Replay } from "@/components/Replay";
import { Copy } from "@/components/Submit";

const NOTE_FIELDS = [
  "Claim and source location",
  "Methods, controls and exclusions",
  "Alternative explanations and uncertainty",
  "Questions for the authors",
] as const;

const SAMPLE =
  "Results\n3 of 8 (75.0%) participants responded. In the control group, 2 of 8 (25.0%) responded.\nThe test gave t(28) = 1.20, p = .004.";

const LIMITS_NOTE =
  "Local checks cover readable text and known statistical patterns. The AI review checks claims, methods, and tables across sections and replays proposed math through PubBug's calculator. Check every flag against your raw data and figures.";

type DeterministicResult = ReturnType<typeof inspect>;

function Findings({ items }: { items: DeterministicResult["flags"] }) {
  return items.map(({ label, quote, reason, advice, where }) => (
    <article className="card" key={JSON.stringify([where, label, quote, reason])}>
      <strong>
        {where} · {label}
      </strong>
      <blockquote>{quote}</blockquote>
      <p>{reason}</p>
      <small>{advice}</small>
    </article>
  ));
}

function verdictBadge(verdict: PrivateAiAuditResult["verdict"]): {
  label: string;
  className: string;
} {
  if (verdict === "issues_found") {
    return { label: "Issues to check before submitting", className: "pill pill-warn" };
  }
  if (verdict === "clean") {
    return { label: "No mismatches flagged", className: "pill pill-verified" };
  }
  return { label: "Needs your review", className: "pill pill-muted" };
}

export function ManuscriptChecker({
  initialCapabilities,
}: {
  initialCapabilities: ManagedAiCapabilities;
}) {
  const [text, setText] = useState("");
  const [pdfPages, setPdfPages] = useState<string[] | null>(null);
  const [pdfName, setPdfName] = useState("");
  const [notes, setNotes] = useState<string[]>(() => NOTE_FIELDS.map(() => ""));
  const [result, setResult] = useState<DeterministicResult>();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const [lane, setLane] = useState<ExecutionLane>("companion");
  const [reviewId, setReviewId] = useState("");
  const [reply, setReply] = useState("");

  function resetAgent() {
    setConfirmed(false);
    setReply("");
    setReviewId("");
  }
  const [focus, setFocus] = useState<AuditFocusId>("presubmit");
  const [customQuestion, setCustomQuestion] = useState("");

  const [byokConfigs, setByokConfigs] = useState<Partial<Record<ByokProvider, ByokConfig>>>({});
  const [byokHydrated, setByokHydrated] = useState(false);
  const [apiProvider, setApiProvider] = useState<ByokProvider>("openai");
  const [apiKey, setApiKey] = useState("");
  const [apiModel, setApiModel] = useState(getByokMeta("openai").defaultModel);
  const [apiBaseUrl, setApiBaseUrl] = useState("");
  const [apiPersist, setApiPersist] = useState(false);
  const [apiTesting, setApiTesting] = useState(false);
  const [apiStatus, setApiStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [showKeyEditor, setShowKeyEditor] = useState(false);

  const [capabilities, setCapabilities] = useState<ManagedAiCapabilities>(initialCapabilities);
  const [wallet, setWallet] = useState<UnifiedCreditWallet | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);
  const [walletNotice, setWalletNotice] = useState("");
  const [managedTier, setManagedTier] = useState<ManagedAuditTierId>("standard");
  const [checkoutBusy, setCheckoutBusy] = useState<CreditPackId | null>(null);
  const [shotToken, setShotToken] = useState("");
  const [voucherCode, setVoucherCode] = useState("");
  const [voucherBusy, setVoucherBusy] = useState(false);

  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authHandle, setAuthHandle] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");

  const [companionState, setCompanionState] = useState<
    "idle" | "checking" | "online" | "offline"
  >("idle");
  const [companionVersion, setCompanionVersion] = useState<number | null>(null);

  const [aiRunning, setAiRunning] = useState(false);
  const [aiProgress, setAiProgress] = useState("");
  const [aiError, setAiError] = useState("");
  const [aiAudit, setAiAudit] = useState<PrivateAiAuditResult | null>(null);
  const [dragging, setDragging] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    const hydrate = async () => {
      await Promise.resolve();
      if (!active) return;
      const saved = loadByokConfigs();
      setByokConfigs(saved);
      setByokHydrated(true);
      const firstConfigured = BYOK_PROVIDERS.find((p) => Boolean(saved[p.id]));
      if (firstConfigured) {
        const cfg = saved[firstConfigured.id];
        setApiProvider(firstConfigured.id);
        setApiKey(cfg?.apiKey || "");
        setApiModel(cfg?.model || firstConfigured.defaultModel);
        setApiBaseUrl(cfg?.baseUrl || firstConfigured.defaultBaseUrl || "");
        setApiPersist(cfg?.persist ?? false);
      }

      const params = new URLSearchParams(window.location.search);
      const checkoutState = params.get("checkout") || params.get("credits");
      if (checkoutState !== "success" && checkoutState !== "cancelled") return;
      setLane("credits");
      setWalletLoading(true);
      if (checkoutState === "success") {
        setWalletNotice(
          "Check your balance below. Refresh if payment confirmation is still pending.",
        );
      } else {
        setWalletNotice("Checkout cancelled. You were not charged.");
      }
      try {
        const res = await fetch("/api/credits", { cache: "no-store" });
        if (res.ok && active) {
          const data = (await res.json()) as UnifiedCreditWallet & {
            capabilities?: {
              stripeEnabled?: boolean;
              hostedRunEnabled?: boolean;
              voucherEnabled?: boolean;
            };
          };
          setWallet({
            handle: data.handle ?? null,
            balance: typeof data.balance === "number" ? data.balance : 0,
            tokenBalance: typeof data.tokenBalance === "number" ? data.tokenBalance : 0,
            tokenValid: Boolean(data.tokenValid),
            transactions: Array.isArray(data.transactions) ? data.transactions : [],
          });
          if (data.capabilities) {
            setCapabilities((prev) => ({
              ...prev,
              billingConfigured: prev.billingConfigured && Boolean(data.capabilities?.stripeEnabled),
              voucherEnabled: Boolean(data.capabilities?.voucherEnabled),
            }));
          }
        }
      } catch {}
      if (active) setWalletLoading(false);
    };
    void hydrate();
    return () => {
      active = false;
    };
  }, []);

  const manuscriptSourceText = pdfPages ? pdfPages.join("\n\n") : text;
  const hasManuscript = Boolean(manuscriptSourceText.trim());
  const activeMeta = getByokMeta(apiProvider);
  const activeByok = byokHydrated ? byokConfigs[apiProvider] : undefined;
  const selectedModel = managedTier === "standard" ? capabilities.standardModelLabel : capabilities.crossModelLabels.join(" + ");

  async function loadCreditsWallet(tokenOverride?: string) {
    setWalletLoading(true);
    setWalletNotice("");
    try {
      const tok = (tokenOverride ?? shotToken).trim();
      const query = tok ? `?token=${encodeURIComponent(tok)}` : "";
      const res = await fetch(`/api/credits${query}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Could not load credit wallet.");
      const data = (await res.json()) as UnifiedCreditWallet & {
        capabilities?: {
          stripeEnabled?: boolean;
          hostedRunEnabled?: boolean;
          voucherEnabled?: boolean;
        };
      };
      setWallet({
        handle: data.handle ?? null,
        balance: typeof data.balance === "number" ? data.balance : 0,
        tokenBalance: typeof data.tokenBalance === "number" ? data.tokenBalance : 0,
        tokenValid: Boolean(data.tokenValid),
        transactions: Array.isArray(data.transactions) ? data.transactions : [],
      });
      if (data.capabilities) {
        setCapabilities((prev) => ({
          ...prev,
          billingConfigured: prev.billingConfigured && Boolean(data.capabilities?.stripeEnabled),
          voucherEnabled: Boolean(data.capabilities?.voucherEnabled),
        }));
      }
    } catch (err) {
      setWalletNotice(
        err instanceof Error ? err.message : "Could not reach PubBug credit wallet.",
      );
    } finally {
      setWalletLoading(false);
    }
  }

  function switchLane(next: ExecutionLane) {
    setConfirmed(false);
    setLane(next);
    setAiError("");
    if (next === "credits" && wallet === null && !walletLoading) {
      void loadCreditsWallet();
    }
  }

  function changeText(value: string) {
    resetAgent();
    setText(value);
    setPdfPages(null);
    setPdfName("");
    setResult(undefined);
    setAiAudit(null);
    setError("");
    setAiError("");
  }

  async function openPdf(file: File) {
    resetAgent();
    setBusy("Opening PDF…");
    setError("");
    setAiError("");
    try {
      const pages = await readPages(file, setBusy);
      const review = inspect(pages, true);
      setNotes(NOTE_FIELDS.map(() => ""));
      setText("");
      setPdfPages(pages);
      setPdfName(file.name);
      setResult(review);
      setAiAudit(null);
      setCustomQuestion("");
    } catch (e) {
      setResult(undefined);
      setPdfPages(null);
      setPdfName("");
      setError(
        e instanceof Error &&
          /^(Choose a PDF|This PDF has|No readable text)/.test(e.message)
          ? e.message
          : "Could not read this PDF. Try an unlocked copy or paste the text.",
      );
    } finally {
      setBusy("");
    }
  }

  function selectApiProvider(next: ByokProvider) {
    setConfirmed(false);
    setApiProvider(next);
    const saved = byokConfigs[next];
    const nextMeta = getByokMeta(next);
    setApiKey(saved?.apiKey || "");
    setApiModel(saved?.model || nextMeta.defaultModel);
    setApiBaseUrl(saved?.baseUrl || nextMeta.defaultBaseUrl || "");
    setApiPersist(saved?.persist ?? false);
    setApiStatus(null);
    setShowKeyEditor(!saved);
  }

  async function handleSaveByok(testFirst: boolean) {
    setApiStatus(null);
    const config: ByokConfig = {
      provider: apiProvider,
      apiKey: apiKey.trim(),
      model: apiModel.trim() || activeMeta.defaultModel,
      ...(apiProvider === "custom"
        ? { baseUrl: apiBaseUrl.trim() || activeMeta.defaultBaseUrl }
        : {}),
      persist: apiPersist,
    };
    if (activeMeta.requiresKey && !config.apiKey) {
      setApiStatus({
        kind: "err",
        text: `Enter your ${activeMeta.label} key first.`,
      });
      return;
    }
    if (testFirst) {
      setApiTesting(true);
      const check = await testByokConnection(config);
      setApiTesting(false);
      if (!check.ok) {
        setApiStatus({ kind: "err", text: check.error });
        return;
      }
      setByokConfigs(saveByokConfig(config));
      setShowKeyEditor(false);
      setApiStatus({
        kind: "ok",
        text: `Connected directly to ${activeMeta.label} (${check.model}).`,
      });
      return;
    }
    setByokConfigs(saveByokConfig(config));
    setShowKeyEditor(false);
    setApiStatus({
      kind: "ok",
      text: `Saved ${activeMeta.label} (${config.model}) in this browser.`,
    });
  }

  function handleRemoveByok(provider: ByokProvider) {
    const next = removeByokConfig(provider);
    setByokConfigs(next);
    if (provider === apiProvider) {
      setApiKey("");
      setShowKeyEditor(true);
    }
    setApiStatus(null);
  }

  function ensureDeterministicScan(): DeterministicResult | undefined {
    if (result) return result;
    if (pdfPages) {
      const scan = inspect(pdfPages, true);
      setResult(scan);
      return scan;
    }
    if (text.trim()) {
      const scan = inspect([text], false);
      setResult(scan);
      return scan;
    }
    return undefined;
  }

  async function runByokAudit() {
    if (!hasManuscript) {
      setAiError("Upload a PDF or paste your manuscript text above first.");
      return;
    }
    const config: ByokConfig = activeByok ?? {
      provider: apiProvider,
      apiKey: apiKey.trim(),
      model: apiModel.trim() || activeMeta.defaultModel,
      ...(apiProvider === "custom"
        ? { baseUrl: apiBaseUrl.trim() || activeMeta.defaultBaseUrl }
        : {}),
      persist: apiPersist,
    };
    if (activeMeta.requiresKey && !config.apiKey) {
      setShowKeyEditor(true);
      setAiError(
        `Add your ${activeMeta.label} key below to run the review straight from your browser.`,
      );
      return;
    }
    if (!activeByok) {
      setByokConfigs(saveByokConfig(config));
    }

    if (!confirmed) return;
    setConfirmed(false);
    const preScan = ensureDeterministicScan();
    const promptText = buildPrivateManuscriptPrompt({
      manuscriptText: manuscriptSourceText,
      focus,
      preScanFlags: preScan?.flags.map((f) => ({
        where: f.where,
        label: f.label,
        quote: f.quote,
        reason: f.reason,
      })),
      contextGuardrails: preScan?.context.map((c) => c.advice),
      customQuestion,
    });

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setAiRunning(true);
    setAiError("");
    setAiProgress(`Connecting directly to ${activeMeta.label}…`);
    const started = Date.now();

    try {
      const raw = await runByokStream(
        config,
        promptText,
        {
          onProgress: (msg) => setAiProgress(msg),
          onDelta: () => {},
        },
        controller.signal,
      );
      const parsed = parsePrivateAiAudit(raw, {
        custodyClass: "user-managed-ai",
        providerLabel: `${activeMeta.label} (direct from browser)`,
        modelsUsed: [config.model || activeMeta.defaultModel],
        focus,
        durationMs: Date.now() - started,
      });
      setAiAudit(parsed);
      setAiProgress("");
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : "Private AI review could not complete.",
      );
    } finally {
      setAiRunning(false);
      setAiProgress("");
    }
  }

  async function runManagedAudit() {
    if (!hasManuscript) {
      setAiError("Upload a PDF or paste your manuscript text above first.");
      return;
    }
    if (!confirmed) return;
    setConfirmed(false);
    const preScan = ensureDeterministicScan();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setAiRunning(true);
    setAiError("");
    setAiProgress(
      managedTier === "cross_model"
        ? "Running two-model review through PubBug…"
        : "Running private review through PubBug…",
    );

    try {
      const res = await fetch("/api/private-audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          manuscriptText: manuscriptSourceText,
          focus,
          tier: managedTier,
          ...(shotToken.trim() ? { shotToken: shotToken.trim() } : {}),
          ...(customQuestion.trim() ? { customQuestion: customQuestion.trim() } : {}),
          preScanFlags: preScan?.flags.slice(0, 25).map((f) => ({
            where: f.where,
            label: f.label,
            quote: f.quote,
            reason: f.reason,
          })),
          contextGuardrails: preScan?.context.slice(0, 8).map((c) => c.advice),
        }),
        signal: controller.signal,
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        audit?: PrivateAiAuditResult;
        creditSource?: "account" | "token";
        remainingBalance?: number;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.audit) {
        throw new Error(json.error || `Managed AI request failed (${res.status}).`);
      }
      setAiAudit(json.audit);
      if (wallet && typeof json.remainingBalance === "number") {
        setWallet(
          json.creditSource === "token"
            ? { ...wallet, tokenBalance: json.remainingBalance }
            : { ...wallet, balance: json.remainingBalance },
        );
      }
      void loadCreditsWallet();
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        setAiError("Stopped.");
      } else {
        setAiError(
          err instanceof Error ? err.message : "Managed AI audit could not complete.",
        );
      }
    } finally {
      setAiRunning(false);
      setAiProgress("");
    }
  }

  async function handleAccountAuth(e: React.FormEvent) {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError("");
    try {
      const res = await fetch("/api/account", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          op: authMode,
          handle: authHandle.trim().toLowerCase(),
          password: authPassword,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        handle?: string | null;
        error?: string;
      };
      if (!res.ok || !json.handle) {
        throw new Error(json.error || "Sign-in failed.");
      }
      setAuthPassword("");
      await loadCreditsWallet();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleBuyPack(packId: CreditPackId) {
    setCheckoutBusy(packId);
    setWalletNotice("");
    try {
      const res = await fetch("/api/credits/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ packId, returnPath: "/notebook" }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        checkoutUrl?: string;
        error?: string;
      };
      if (!res.ok || !json.checkoutUrl) {
        throw new Error(json.error || "Could not open Stripe Checkout.");
      }
      window.location.assign(json.checkoutUrl);
    } catch (err) {
      setWalletNotice(
        err instanceof Error ? err.message : "Could not start checkout.",
      );
      setCheckoutBusy(null);
    }
  }

  async function handleRedeemVoucher(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = voucherCode.trim();
    if (!cleaned) return;
    setVoucherBusy(true);
    setWalletNotice("");
    try {
      const res = await fetch("/api/credits", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: cleaned }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        redeemed?: boolean;
        creditsAdded?: number;
        shotToken?: string;
        balance?: number;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || "Could not redeem credit code.");
      }
      setVoucherCode("");
      if (json.shotToken) {
        setShotToken(json.shotToken);
        setWalletNotice(
          `Code redeemed (${json.creditsAdded ?? 0} credits). Save your token: ${json.shotToken}`,
        );
        await loadCreditsWallet(json.shotToken);
      } else {
        setWalletNotice(
          json.redeemed
            ? `Code redeemed. Available balance: ${json.balance ?? 0} credits.`
            : "Code was already redeemed on your account.",
        );
        await loadCreditsWallet();
      }
    } catch (err) {
      setWalletNotice(
        err instanceof Error ? err.message : "Could not redeem credit code.",
      );
    } finally {
      setVoucherBusy(false);
    }
  }

  async function detectLocalCompanion() {
    setCompanionState("checking");
    try {
      const res = await fetch("http://127.0.0.1:3976/status", {
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) {
        setCompanionState("offline");
        return;
      }
      const data = (await res.json().catch(() => ({}))) as { version?: number };
      setCompanionVersion(typeof data.version === "number" ? data.version : null);
      setCompanionState("online");
    } catch {
      setCompanionState("offline");
    }
  }

  function downloadReview() {
    const content = exportPrivateReview({
      limits: LIMITS_NOTE,
      deterministic: result,
      aiAudit: aiAudit ?? undefined,
      noteFields: NOTE_FIELDS,
      notes,
    });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(
      new Blob([content], { type: "text/plain;charset=utf-8" }),
    );
    link.download = "private-review.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  const requiredCredits = tierCreditCost(managedTier);
  const availableCredits = shotToken.trim()
    ? wallet?.tokenValid
      ? wallet.tokenBalance
      : 0
    : wallet?.balance ?? 0;
  const tooLong = manuscriptSourceText.length > PRIVATE_MANUSCRIPT_AI_CHAR_LIMIT;
  const canRunManaged =
    confirmed && manuscriptSourceText.trim().length >= 20 && !tooLong &&
    hasManuscript &&
    !aiRunning &&
    !busy &&
    capabilities.managedAiConfigured &&
    (managedTier !== "cross_model" || capabilities.crossModelReady) &&
    availableCredits >= requiredCredits;

  return (
    <div className="narrow manuscript">
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/tools">Tools</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">Private AI manuscript check</span>
      </nav>
      <h1>Check your manuscript privately</h1>
      <p className="page-lead">Check the numbers in your draft before you submit it. No account is needed for the free scan.</p>
      <aside className="custody-banner" aria-label="Manuscript privacy">
        <ShieldCheck size={22} aria-hidden="true" />
        <div>
          <strong>Nothing you check here is published.</strong>
          <p>Your draft, notes and results stay out of public searches, paper records and community discussions. PubBug won’t notify authors, journals or reviewers.</p>
          <details>
            <summary>Who can see my draft?</summary>
            <p><b>Free scan.</b> This browser reads the PDF or pasted text. The scan sends nothing to PubBug or an AI provider.</p>
            <p><b>Your agent.</b> Copying puts draft text on your clipboard. When you paste it into a chat, that service’s data policies apply. PubBug checks the reply in this tab.</p>
            <p><b>Optional AI review.</b> You choose whether to send text to your provider or through PubBug. Review the destination below first. Only send material you have permission to share.</p>
            <p><b>When you finish.</b> Clear all removes the draft, question, results and notes from this tab. It cannot erase downloads, clipboard contents or copies you shared elsewhere.</p>
          </details>
        </div>
      </aside>

      <article className="card">
        <div
          onDragEnter={(e) => {
            e.preventDefault();
            if (!busy && !aiRunning) setDragging(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!busy && !aiRunning) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (busy || aiRunning) return;
            const file = e.dataTransfer.files?.[0];
            if (file) void openPdf(file);
          }}
        >
          <label
            className={dragging ? "dropzone-box drop-active" : "dropzone-box"}
            style={{ marginBottom: 16 }}
          >
            <FileText size={20} aria-hidden="true" />
            <span className="dropzone-title">
              {pdfName
                ? `Loaded PDF: ${pdfName} (${pdfPages?.length ?? 0} pages) · drop or choose another`
                : "Drop or choose a manuscript PDF · up to 30 MB"}
            </span>
            <span className="dropzone-sub">
              Read in this browser · No file upload
            </span>
            <input
              type="file"
              accept=".pdf,application/pdf"
              disabled={Boolean(busy) || aiRunning}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void openPdf(file);
              }}
            />
          </label>
        </div>
        <label>
          Or paste your manuscript or results
          <textarea
            rows={5}
            aria-label="Results excerpt or manuscript"
            disabled={Boolean(busy) || aiRunning}
            spellCheck={false}
            autoComplete="off"
            value={text}
            placeholder="Paste Abstract, Results, or Tables. Example: 3 of 8 (75.0%), t(28) = 1.20, p = .004"
            onKeyDown={(e) => {
              if (
                (e.metaKey || e.ctrlKey) &&
                e.key === "Enter" &&
                !busy &&
                !aiRunning &&
                hasManuscript &&
                text.length <= limit
              ) {
                e.preventDefault();
                setResult(
                  pdfPages ? inspect(pdfPages, true) : inspect([text], false),
                );
              }
            }}
            onChange={(e) => {
              changeText(e.target.value);
            }}
          />
        </label>
        <div className="actions">
          <button
            type="button"
            disabled={
              Boolean(busy) || aiRunning || !hasManuscript || text.length > limit
            }
            onClick={() =>
              setResult(
                pdfPages ? inspect(pdfPages, true) : inspect([text], false),
              )
            }
          >
            Check locally · free
          </button>
          {!text && !pdfPages && !result && (
            <button
              type="button"
              className="run"
              disabled={Boolean(busy) || aiRunning}
              onClick={() => {
                  setText(SAMPLE);
                setResult(inspect([SAMPLE], false));
              }}
            >
              Try an example
            </button>
          )}
          <button
            type="button"
            className="run"
            disabled={
              Boolean(busy) ||
              aiRunning ||
              !(text || pdfPages || result || aiAudit || customQuestion || reply || notes.some(Boolean))
            }
            onClick={() => {
              setCustomQuestion("");
              changeText("");
              setNotes(NOTE_FIELDS.map(() => ""));
            }}
          >
            Clear all
          </button>
        </div>
        {busy && <p role="status">{busy}</p>}
        {error && <p role="alert">{error}</p>}
        {text.length > limit && (
          <p role="alert">Paste up to 500,000 characters at a time.</p>
        )}
        <small>
          The free scan checks counts, percentages, confidence intervals, p-values, means, model metrics and wording. Have spreadsheets or figures too?{" "}
          <a href="/lab?lens=sheet">
            Open them in Forensic Lab
          </a>
        </small>
      </article>

      {result && (
        <section aria-label="Private results">
          <h2 role="status">
            {result.flags.length
              ? `${result.flags.length} ${result.flags.length === 1 ? "flag" : "flags"} to review`
              : result.matches.length
                ? "No flags in the checks run"
                : "No flags or matching calculations found"}
          </h2>
          <p>
            {result.coverage} {LIMITS_NOTE}
          </p>
          {result.context.map((c) => (
            <p className="notice" key={c.id}>
              {c.advice}
            </p>
          ))}
          <Findings items={result.flags} />
          {Boolean(result.matches.length) && (
            <details>
              <summary>Matching calculations ({result.matches.length})</summary>
              <Findings items={result.matches} />
            </details>
          )}
        </section>
      )}

      <section className="card private-ai-card" aria-label="AI manuscript review">
        <div className="private-ai-head">
          <div>
            <h2>Optional AI review</h2>
            <p className="private-ai-sub">
              PubBug recalculates supported arithmetic. Check the inputs and assumptions against your source data.
            </p>
          </div>
        </div>

        <div
          className="custody-lane-grid"
          role="tablist"
          aria-label="Choose AI execution and privacy route"
        >
          <button
            type="button"
            role="tab"
            aria-selected={lane === "byok"}
            className={lane === "byok" ? "custody-lane active" : "custody-lane"}
            onClick={() => switchLane("byok")}
          >
            <span className="custody-lane-title">
              <KeyRound size={14} /> Your own AI (API key / Ollama)
            </span>
            <small>Direct from browser · Never touches PubBug</small>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={lane === "credits"}
            className={
              lane === "credits" ? "custody-lane active" : "custody-lane"
            }
            onClick={() => switchLane("credits")}
          >
            <span className="custody-lane-title">
              <Coins size={14} /> Pay per check
            </span>
            <small>{capabilities.managedAiConfigured && capabilities.billingConfigured ? `$${CREDIT_PACKS[0]?.priceUsd} for one check · No subscription` : "Purchases unavailable"}</small>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={lane === "companion"}
            className={
              lane === "companion" ? "custody-lane active" : "custody-lane"
            }
            onClick={() => switchLane("companion")}
          >
            <span className="custody-lane-title">
              <Plug size={14} /> Use your agent
            </span>
            <small>Copy a review request · No API key needed</small>
          </button>
        </div>

        <div className="private-focus-bar">
          <span className="private-focus-label">Review focus</span>
          <div className="byok-provider-grid" style={{ margin: "6px 0 10px" }}>
            {AUDIT_FOCUSES.map((item) => (
              <button
                key={item.id}
                type="button"
                className={focus === item.id ? "chip-btn active" : "chip-btn"}
                onClick={() => { resetAgent(); setFocus(item.id); }}
              >
                {item.shortLabel}
              </button>
            ))}
          </div>
          <label className="private-question-label">
            Optional focus question for the AI
            <input
              type="text"
              value={customQuestion}
              spellCheck={false}
              autoComplete="off"
              maxLength={500}
              placeholder="e.g. Check whether Table 2 denominators match the Abstract and CONSORT flow"
              onChange={(e) => { resetAgent(); setCustomQuestion(e.target.value); }}
            />
          </label>
        </div>

        {tooLong && <p role="alert">AI reviews cover up to 200,000 characters. Paste a shorter section to review.</p>}
        {lane === "byok" && (
          <div className="private-lane-body">
            <p className="custody-banner">
              <ShieldCheck size={15} />{" "}
              <span>
                <b>Skips PubBug servers:</b> Requests go straight from this tab to your AI provider (or local Ollama). PubBug receives neither your draft nor your key.
              </span>
            </p>

            <div className="byok-provider-grid">
              {BYOK_PROVIDERS.map((p) => {
                const configured = Boolean(byokConfigs[p.id]);
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={
                      apiProvider === p.id ? "chip-btn active" : "chip-btn"
                    }
                    onClick={() => selectApiProvider(p.id)}
                  >
                    {configured && <Check size={12} />}
                    {p.shortLabel}
                  </button>
                );
              })}
            </div>

            {activeByok && !showKeyEditor ? (
              <div className="byok-ready-row">
                <span className="pill pill-verified">
                  {activeMeta.shortLabel} · {activeByok.model}
                </span>
                <small>
                  {activeByok.persist ? "Saved on device" : "This tab only"}
                </small>
                <button
                  type="button"
                  className="chip-btn"
                  onClick={() => setShowKeyEditor(true)}
                >
                  Edit key / model
                </button>
                <button
                  type="button"
                  className="chip-btn danger-chip"
                  onClick={() => handleRemoveByok(apiProvider)}
                >
                  <Trash2 size={11} /> Remove
                </button>
              </div>
            ) : (
              <div className="byok-form">
                {apiProvider === "custom" && (
                  <label>
                    OpenAI-compatible base URL
                    <input
                      type="url"
                      value={apiBaseUrl}
                      onChange={(e) => { setConfirmed(false); setApiBaseUrl(e.target.value); }}
                      placeholder="http://127.0.0.1:11434/v1"
                    />
                  </label>
                )}
                <label>
                  {activeMeta.requiresKey
                    ? `${activeMeta.label} key`
                    : "API key (optional for Ollama)"}
                  <input
                    type="password"
                    autoComplete="off"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={activeMeta.keyPlaceholder}
                  />
                  <small>{activeMeta.keyHint}</small>
                </label>
                <label>
                  Model
                  <input
                    list={`private-byok-models-${apiProvider}`}
                    value={apiModel}
                    onChange={(e) => { setConfirmed(false); setApiModel(e.target.value); }}
                    placeholder={activeMeta.defaultModel}
                  />
                  <datalist id={`private-byok-models-${apiProvider}`}>
                    {activeMeta.models.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </datalist>
                </label>
                <label className="byok-remember">
                  <input
                    type="checkbox"
                    checked={apiPersist}
                    onChange={(e) => setApiPersist(e.target.checked)}
                  />
                  <span>
                    Remember key on this device (unchecked = cleared when this tab
                    closes)
                  </span>
                </label>
                <div className="actions">
                  <button
                    type="button"
                    className="run"
                    disabled={apiTesting}
                    onClick={() => void handleSaveByok(true)}
                  >
                    {apiTesting
                      ? "Testing…"
                      : `Test & connect ${activeMeta.shortLabel}`}
                  </button>
                  <button
                    type="button"
                    className="run"
                    disabled={apiTesting}
                    onClick={() => void handleSaveByok(false)}
                  >
                    Save key
                  </button>
                </div>
                {apiStatus && (
                  <p
                    role="status"
                    className={
                      apiStatus.kind === "err" ? "notice" : "byok-ok-note"
                    }
                  >
                    {apiStatus.text}
                  </p>
                )}
              </div>
            )}

            {hasManuscript && <label className="custody-banner">
              <input type="checkbox" checked={confirmed} disabled={aiRunning} onChange={e => setConfirmed(e.target.checked)} />
              <span>I agree to send draft text, scan findings and my question to {activeMeta.label} for this review. Their data policy applies.</span>
            </label>}
            <div className="actions">
              <button
                type="button"
                disabled={!confirmed || tooLong || aiRunning || Boolean(busy) || !hasManuscript}
                onClick={() => void runByokAudit()}
              >
                Run private AI review with{" "}
                {activeMeta.shortLabel}
              </button>
              {aiRunning && (
                <button
                  type="button"
                  className="run"
                  onClick={() => abortRef.current?.abort()}
                >
                  <Square size={13} /> Stop
                </button>
              )}
            </div>
          </div>
        )}

        {lane === "credits" && (
          <div className="private-lane-body">
            <p className="custody-banner">
              <ShieldCheck size={15} />{" "}
              <span>
                One standard check costs one credit. No subscription. PubBug sends your text to the selected provider and keeps a credit receipt. The provider’s retention policy applies.
              </span>
            </p>

            {!capabilities.managedAiConfigured ? (
              <p role="status">Paid reviews are unavailable. Use your agent or run the free browser check above.</p>
            ) : (
              <>
            <p>Stripe handles payment. It receives the credit pack and your account name, never your manuscript or results.</p>
            <div className="credit-tier-grid">
              {MANAGED_AUDIT_TIERS.map((tier) => {
                const disabled =
                  tier.id === "cross_model" &&
                  capabilities.managedAiConfigured &&
                  !capabilities.crossModelReady;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    disabled={disabled}
                    className={
                      managedTier === tier.id
                        ? "credit-tier-card active"
                        : "credit-tier-card"
                    }
                    onClick={() => { setConfirmed(false); setManagedTier(tier.id); }}
                  >
                    <div className="credit-tier-top">
                      <strong>{tier.label}</strong>
                      <span className="pill">
                        {tier.credits} {tier.credits === 1 ? "credit" : "credits"}
                      </span>
                    </div>
                    <small>{tier.description}</small>
                  </button>
                );
              })}
            </div>

            {walletLoading && <p role="status">Loading credit wallet…</p>}
            {walletNotice && (
              <p className="notice" role="status">
                {walletNotice}
              </p>
            )}

            <div className="credit-wallet-box">
              <div className="credit-wallet-bar">
                <div>
                  {wallet?.handle ? (
                    <>
                      <strong>@{wallet.handle}</strong> ·{" "}
                      <span className="pill pill-verified">
                        {wallet.balance}{" "}
                        {wallet.balance === 1 ? "credit" : "credits"} available
                      </span>
                    </>
                  ) : shotToken.trim() && wallet?.tokenValid ? (
                    <span className="pill pill-verified">
                      Credit token · {wallet.tokenBalance}{" "}
                      {wallet.tokenBalance === 1 ? "credit" : "credits"}
                    </span>
                  ) : (
                    <span>Sign in below to buy credits.</span>
                  )}
                </div>
                <button
                  type="button"
                  className="chip-btn"
                  disabled={walletLoading}
                  onClick={() => void loadCreditsWallet()}
                >
                  <RefreshCw size={12} /> Refresh
                </button>
              </div>

              {capabilities.billingConfigured && wallet?.handle && <>
              <p>Checkout opens in this tab. Save your review first and reopen your draft after payment.</p>
              <div className="credit-pack-grid">
                {CREDIT_PACKS.map((pack) => (
                  <div key={pack.id} className="credit-pack-card">
                    <div className="credit-pack-top">
                      <strong>
                        {pack.credits}{" "}
                        {pack.credits === 1 ? "credit" : "credits"}
                      </strong>
                      <span>${pack.priceUsd}</span>
                    </div>
                    <small>
                      {pack.perShotLabel} · {pack.bestFor}
                    </small>
                    <button
                      type="button"
                      className="run"
                      disabled={
                        !capabilities.billingConfigured || checkoutBusy !== null
                      }
                      onClick={() => void handleBuyPack(pack.id)}
                    >
                      {checkoutBusy === pack.id
                        ? "Opening Stripe…"
                        : capabilities.billingConfigured
                          ? `Buy ${pack.name}`
                          : "Stripe checkout standby"}
                    </button>
                  </div>
                ))}
              </div>

              </>}
              <div className="credit-auth-fields">
                <label>
                  Guest credit token (optional)
                  <input
                    type="password"
                    autoComplete="off"
                    value={shotToken}
                    placeholder="pb_shot_..."
                    onChange={(e) => setShotToken(e.target.value)}
                    onBlur={() => {
                      if (shotToken.trim()) void loadCreditsWallet(shotToken);
                    }}
                  />
                </label>
                {capabilities.voucherEnabled && (
                  <form
                    onSubmit={(e) => void handleRedeemVoucher(e)}
                    style={{ display: "grid", gap: 4 }}
                  >
                    <label>
                      Voucher code
                      <input
                        type="text"
                        value={voucherCode}
                        placeholder="Enter credit code"
                        onChange={(e) => setVoucherCode(e.target.value)}
                      />
                    </label>
                    <button
                      type="submit"
                      className="run"
                      disabled={voucherBusy || !voucherCode.trim()}
                    >
                      {voucherBusy ? "Redeeming…" : "Redeem code"}
                    </button>
                  </form>
                )}
              </div>
            </div>

            {wallet && !wallet.handle && (
              <form
                className="credit-auth-box"
                onSubmit={(e) => void handleAccountAuth(e)}
              >
                <div className="credit-auth-head">
                  <strong>
                    {authMode === "login"
                      ? "Sign in to use account credits"
                      : "Create a PubBug account for credits"}
                  </strong>
                  <button
                    type="button"
                    className="journal-link"
                    onClick={() =>
                      setAuthMode(authMode === "login" ? "register" : "login")
                    }
                  >
                    {authMode === "login"
                      ? "Need an account?"
                      : "Already have an account?"}
                  </button>
                </div>
              <div className="credit-auth-fields">
                  <label>
                    PubBug handle
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={24}
                      value={authHandle}
                      placeholder="your-handle"
                      onChange={(e) => setAuthHandle(e.target.value)}
                    />
                  </label>
                  <label>
                    Password (12+ characters)
                    <input
                      type="password"
                      required
                      minLength={12}
                      maxLength={128}
                      value={authPassword}
                      onChange={(e) => setAuthPassword(e.target.value)}
                    />
                  </label>
                </div>
                <div className="actions">
                  <button type="submit" disabled={authBusy}>
                    {authBusy
                      ? "Working…"
                      : authMode === "login"
                        ? "Sign in"
                        : "Create account"}
                  </button>
                </div>
                {authError && <p role="alert">{authError}</p>}
              </form>
            )}

            {hasManuscript && <>
              <p>PubBug forwards extracted text, scan findings and your question to <strong>{selectedModel}</strong>. Your PDF file and private notes stay in this tab. PubBug keeps a credit receipt, without draft text or results.</p>
              {selectedModel?.includes("Google") && <p>Google logs prompts and replies for a limited time to detect abuse. Under its paid API terms, Google does not use them to improve its products. <a href="https://ai.google.dev/gemini-api/terms#paid-services" target="_blank" rel="noreferrer">Google data terms</a></p>}
              {selectedModel?.includes("OpenAI") && <p>OpenAI may keep text for abuse monitoring, normally for up to 30 days. Legal or safety exceptions can extend this. <a href="https://developers.openai.com/api/docs/guides/your-data" target="_blank" rel="noreferrer">OpenAI data controls</a></p>}
              <label className="custody-banner">
                <input type="checkbox" checked={confirmed} disabled={aiRunning} onChange={e => setConfirmed(e.target.checked)} />
                <span>I have permission to send this text to {selectedModel} for this review.</span>
              </label>
              {manuscriptSourceText.trim().length < 20 && <p>Include at least 20 characters for a paid review.</p>}
            </>}
            <div className="actions">
              <button
                type="button"
                disabled={!canRunManaged}
                onClick={() => void runManagedAudit()}
              >
                Send for private review ({requiredCredits}{" "}
                {requiredCredits === 1 ? "credit" : "credits"})
              </button>
              {aiRunning && (
                <button
                  type="button"
                  className="run"
                  onClick={() => abortRef.current?.abort()}
                >
                  <Square size={13} /> Stop
                </button>
              )}
            </div>
              </>
            )}
          </div>
        )}

        {lane === "companion" && (
          <div className="private-lane-body">
            <p>Copy your draft, local findings and question into a new chat with your agent. Only share text your provider is allowed to process. Paste the JSON reply here to check the calculations in this browser.</p>
            {!hasManuscript ? <p>Add a PDF or paste text above to start.</p> : !tooLong && !aiRunning && !busy && (
              <>
                <Copy
                  key={manuscriptSourceText + focus + customQuestion}
                  label="Copy draft and review instructions"
                  value={() => {
                    const id = reviewId || crypto.randomUUID();
                    setReviewId(id);
                    const scan = ensureDeterministicScan();
                    return buildPrivateManuscriptPrompt({
                      reviewId: id, manuscriptText: manuscriptSourceText, focus, customQuestion,
                      preScanFlags: scan?.flags.map(({ where, label, quote, reason }) => ({ where, label, quote, reason })),
                      contextGuardrails: scan?.context.map(c => c.advice),
                    });
                  }}
                />
                {reviewId && <>
                  <label>Agent’s JSON reply
                    <textarea rows={4} spellCheck={false} autoComplete="off" maxLength={150000} value={reply} onChange={e => setReply(e.target.value)} />
                  </label>
                  <button type="button" disabled={!reply.trim()} onClick={() => {
                    setAiError("");
                    try {
                      const audit = parsePrivateAiAudit(reply, {
                        strict: true, manuscriptText: manuscriptSourceText, reviewId,
                        custodyClass: "user-managed-ai", providerLabel: "Your agent",
                        modelsUsed: ["Imported review"], focus, durationMs: 0,
                      });
                      setAiAudit(audit);
                      setReply("");
                    } catch (importError) {
                      setAiError(importError instanceof Error ? importError.message : "Check the JSON reply.");
                    }
                  }}>Check agent reply</button>
                </>}
              </>
            )}
            <details>
              <summary>Connect an installed agent with Companion</summary>
            <p className="custody-banner">
              <ShieldCheck size={15} />{" "}
              <span>
                <b>Runs on your computer:</b> PubBug Companion connects this tab on <code>127.0.0.1:3976</code> to your installed Claude Code, Codex, Gemini CLI, OpenCode, or Antigravity account. Your AI tool may send the draft to its provider.
              </span>
            </p>
            <div className="actions">
              <button
                type="button"
                className="run"
                disabled={companionState === "checking"}
                onClick={() => void detectLocalCompanion()}
              >
                <RefreshCw size={14} />{" "}
                {companionState === "checking"
                  ? "Checking 127.0.0.1:3976…"
                  : "Detect local companion"}
              </button>
              <a className="cta" href="/studio?mode=presubmit">
                Open Pre-submission Studio
              </a>
            </div>
            {companionState === "online" && (
              <p className="byok-ok-note" role="status">
                Local Companion is running
                {companionVersion ? ` (v${companionVersion})` : ""}. Open
                Pre-submission Studio to stream CLI reviews and compare models side by side.
              </p>
            )}
            {companionState === "offline" && (
              <p className="notice" role="status">
                Local Companion isn&apos;t running on port 3976 yet. Start it with the command below, or switch to{" "}
                <button
                  type="button"
                  className="journal-link"
                  onClick={() => switchLane("byok")}
                >
                  Your own API key
                </button>{" "}
                with no install.
              </p>
            )}
            <pre>npx -y https://pubbug.org/companion.tgz --open</pre>
            <Copy
              label="Copy command"
              value="npx -y https://pubbug.org/companion.tgz --open"
            />
            </details>
          </div>
        )}

        {aiProgress && (
          <p role="status" className="byok-ok-note">
            {aiProgress}
          </p>
        )}
        {aiError && <p role="alert">{aiError}</p>}
      </section>

      {aiAudit && (
        <section
          aria-label="Private AI audit results"
          className="private-ai-results"
        >
          <article className="card">
            <div className="private-ai-result-meta">
              <span className={verdictBadge(aiAudit.verdict).className}>
                {verdictBadge(aiAudit.verdict).label}
              </span>
              <span className="pill">
                {CUSTODY_DESCRIPTIONS[aiAudit.custodyClass].badge}
              </span>
              <small>
                {aiAudit.modelsUsed.join(" + ")}{aiAudit.durationMs > 0 && ` · ${(aiAudit.durationMs / 1000).toFixed(1)}s`}
              </small>
            </div>
            <h2>AI summary</h2>
            <p style={{ whiteSpace: "pre-line" }}>{aiAudit.summary}</p>
            {aiAudit.crossModel && (
              <div className="notice">
                <strong>Where the two models agreed:</strong>{" "}
                {aiAudit.crossModel.agreementSummary}
              </div>
            )}
            <small>{aiAudit.limitations}</small>
          </article>

          {aiAudit.verifiedMathFindings.length > 0 && (
            <section>
              <h3>
                Reproduced math issues (
                {aiAudit.verifiedMathFindings.length})
              </h3>
              {aiAudit.verifiedMathFindings.map((item) => (
                <article
                  className="card"
                  key={`${item.location}|${item.formula}|${item.reported}`}
                >
                  <div className="private-ai-result-meta">
                    <span className="pill pill-verified">Math verified</span>
                    <strong>
                      {item.location} · {item.proof.method}
                    </strong>
                  </div>
                  <blockquote>{item.excerpt}</blockquote>
                  <Replay proof={item.proof} defaultOpen />
                  <p>
                    <b>Suggested fix:</b> {item.suggestedFix}
                  </p>
                  <small>Assumption checked: {item.assumption}</small>
                </article>
              ))}
            </section>
          )}

          {aiAudit.qualitativeFindings.length > 0 && (
            <section>
              <h3>
                Methods, tables &amp; claim consistency (
                {aiAudit.qualitativeFindings.length})
              </h3>
              {aiAudit.qualitativeFindings.map((item) => (
                <article
                  className="card"
                  key={`${item.location}|${item.category}|${item.issue}`}
                >
                  <div className="private-ai-result-meta">
                    <span
                      className={
                        item.severity === "high"
                          ? "pill pill-warn"
                          : "pill pill-muted"
                      }
                    >
                      {item.severity.toUpperCase()} · {item.category}
                    </span>
                    <strong>{item.location}</strong>
                  </div>
                  {item.quote && <blockquote>{item.quote}</blockquote>}
                  <p>{item.issue}</p>
                  {item.benignCheck && (
                    <small style={{ display: "block", marginBottom: 6 }}>
                      <b>Other explanation tested:</b> {item.benignCheck}
                    </small>
                  )}
                  {item.suggestedFix && (
                    <p>
                      <b>Suggested fix:</b> {item.suggestedFix}
                    </p>
                  )}
                </article>
              ))}
            </section>
          )}

          {aiAudit.preScanTriage.length > 0 && (
            <details open>
              <summary>
                AI notes on the offline scan flags (
                {aiAudit.preScanTriage.length})
              </summary>
              {aiAudit.preScanTriage.map((item) => (
                <article
                  className="card"
                  key={`${item.flagQuote}|${item.assessment}|${item.explanation}`}
                >
                  <strong>{item.assessment.replaceAll("_", " ")}</strong>
                  <blockquote>{item.flagQuote}</blockquote>
                  <p>{item.explanation}</p>
                </article>
              ))}
            </details>
          )}

          {aiAudit.reviewerQuestions.length > 0 && (
            <article className="card">
              <h3>Likely Reviewer #2 questions</h3>
              <ol className="private-reviewer-list">
                {aiAudit.reviewerQuestions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ol>
            </article>
          )}

          {aiAudit.rejectedMathClaims.length > 0 && (
            <details>
              <summary>
                AI math claims that didn&apos;t reproduce (
                {aiAudit.rejectedMathClaims.length})
              </summary>
              <p>
                PubBug replayed these AI-suggested calculations and left them out of the verified list:
              </p>
              {aiAudit.rejectedMathClaims.map((item) => (
                <article
                  className="card"
                  key={`${item.location}|${item.method}|${item.excerpt}|${item.reason}`}
                >
                  <strong>
                    {item.location} · {item.method}
                  </strong>
                  {item.excerpt && <blockquote>{item.excerpt}</blockquote>}
                  <small>{item.reason}</small>
                </article>
              ))}
            </details>
          )}
        </section>
      )}

      <details>
        <summary>Review notes and manual checks</summary>
        <p>
          Compare sample sizes across the abstract, tables, and participant flow. Check figure labels against your source files, and make sure exclusions and primary outcomes match the protocol.
        </p>
        {NOTE_FIELDS.map((f, i) => (
          <label key={f}>
            {f}
            <textarea
              spellCheck={false}
              autoComplete="off"
              value={notes[i]}
              onChange={(e) =>
                setNotes(notes.map((v, j) => (j === i ? e.target.value : v)))
              }
            />
          </label>
        ))}
      </details>

      <div className="actions">
        <button
          type="button"
          disabled={
            Boolean(busy) ||
            aiRunning ||
            !(result || aiAudit || notes.some(Boolean))
          }
          onClick={downloadReview}
        >
          Download review
        </button>
        <small>
          Includes offline checks, AI results, and your notes. Keep this file private.
        </small>
      </div>
    </div>
  );
}
