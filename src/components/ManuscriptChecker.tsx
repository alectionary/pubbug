"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  Coins,
  FileText,
  KeyRound,
  LockKeyhole,
  Plug,
  RefreshCw,
  ShieldCheck,
  Sparkles,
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
  type AuditFocusId,
  type CustodyClass,
  type ExecutionLane,
  type PrivateAiAuditResult,
} from "@/lib/domain/private-audit";
import { PrivacyBadge } from "@/components/SurfaceChrome";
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
  "Deterministic checks cover recognised text and statistical patterns. AI review checks cross-section claims, methods, and tables, and replays proposed calculations through PubBug's math engine. Verify each flag against your raw data and figures.";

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

function custodyForLane(lane: ExecutionLane): CustodyClass {
  if (lane === "credits") return "pubbug-zero-retention";
  if (lane === "byok" || lane === "companion") return "user-managed-ai";
  return "browser-only";
}

function verdictBadge(verdict: PrivateAiAuditResult["verdict"]): {
  label: string;
  className: string;
} {
  if (verdict === "issues_found") {
    return { label: "Issues found before submission", className: "pill pill-warn" };
  }
  if (verdict === "clean") {
    return { label: "No discrepancies flagged", className: "pill pill-verified" };
  }
  return { label: "Needs author review", className: "pill pill-muted" };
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

  const [lane, setLane] = useState<ExecutionLane>("byok");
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
  const [undoSnapshot, setUndoSnapshot] = useState<{
    label: string;
    text: string;
    pdfPages: string[] | null;
    pdfName: string;
    notes: string[];
    result: DeterministicResult | undefined;
    aiAudit: PrivateAiAuditResult | null;
  } | null>(null);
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
          "Payment received. Credits are applied to your PubBug wallet as soon as Stripe confirms.",
        );
      } else {
        setWalletNotice("Checkout was cancelled. No charge was made.");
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
              billingConfigured: Boolean(data.capabilities?.stripeEnabled),
              voucherEnabled: Boolean(data.capabilities?.voucherEnabled),
              managedAiConfigured:
                prev.managedAiConfigured || Boolean(data.capabilities?.hostedRunEnabled),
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
  const activeCustody = custodyForLane(lane);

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
          billingConfigured: Boolean(data.capabilities?.stripeEnabled),
          voucherEnabled: Boolean(data.capabilities?.voucherEnabled),
          managedAiConfigured:
            prev.managedAiConfigured || Boolean(data.capabilities?.hostedRunEnabled),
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
    setLane(next);
    setAiError("");
    if (next === "credits" && wallet === null && !walletLoading) {
      void loadCreditsWallet();
    }
  }

  function changeText(value: string) {
    setText(value);
    setPdfPages(null);
    setPdfName("");
    setResult(undefined);
    setAiAudit(null);
    setError("");
    setAiError("");
  }

  async function openPdf(file: File) {
    const hadContent = Boolean(
      text || pdfPages || result || aiAudit || notes.some(Boolean),
    );
    const previous = hadContent
      ? {
          label: `Replaced previous review with ${file.name}`,
          text,
          pdfPages,
          pdfName,
          notes: [...notes],
          result,
          aiAudit,
        }
      : null;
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
      setUndoSnapshot(previous);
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
        `Add your ${activeMeta.label} key below to run a direct browser AI review.`,
      );
      return;
    }
    if (!activeByok) {
      setByokConfigs(saveByokConfig(config));
    }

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
    const preScan = ensureDeterministicScan();
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setAiRunning(true);
    setAiError("");
    setAiProgress(
      managedTier === "cross_model"
        ? "Running dual-blind cross-model audit on PubBug zero-retention relay…"
        : "Running private AI audit on PubBug zero-retention relay…",
    );

    try {
      const res = await fetch("/api/private-audit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          manuscriptText: manuscriptSourceText.slice(0, 200000),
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
  const canRunManaged =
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
      <div className="eyebrow-row">
        <PrivacyBadge boundary="isolated-preflight" />
        <span className="pill">
          <LockKeyhole size={14} /> {CUSTODY_DESCRIPTIONS[activeCustody].badge}
        </span>
      </div>
      <h1>Check your manuscript privately with AI</h1>
      <p className="page-lead">
        Catch arithmetic slips, impossible p-values, table-text contradictions, and
        methodological gaps before reviewers do. Run AI with your own API key or
        local CLI so your draft never touches PubBug servers, or use zero-retention
        PubBug Credits with no setup.
      </p>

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
              Parsed locally in your browser · nothing sent anywhere until you run an
              AI review below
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
              setUndoSnapshot(null);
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
            Check locally
          </button>
          {!text && !pdfPages && !result && (
            <button
              type="button"
              className="run"
              disabled={Boolean(busy) || aiRunning}
              onClick={() => {
                setUndoSnapshot(null);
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
              !(text || pdfPages || result || aiAudit || notes.some(Boolean))
            }
            onClick={() => {
              setUndoSnapshot({
                label: "Cleared manuscript, results, and notes",
                text,
                pdfPages,
                pdfName,
                notes: [...notes],
                result,
                aiAudit,
              });
              changeText("");
              setNotes(NOTE_FIELDS.map(() => ""));
            }}
          >
            Clear all
          </button>
        </div>
        {undoSnapshot && (
          <div className="undo-toast" role="status" aria-live="polite">
            <span>{undoSnapshot.label}</span>
            <div className="actions" style={{ margin: 0 }}>
              <button
                type="button"
                className="run"
                onClick={() => {
                  const snap = undoSnapshot;
                  setUndoSnapshot(null);
                  setText(snap.text);
                  setPdfPages(snap.pdfPages);
                  setPdfName(snap.pdfName);
                  setNotes(snap.notes);
                  setResult(snap.result);
                  setAiAudit(snap.aiAudit);
                }}
              >
                Undo
              </button>
              <button
                type="button"
                className="chip-btn"
                onClick={() => setUndoSnapshot(null)}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
        {busy && <p role="status">{busy}</p>}
        {error && <p role="alert">{error}</p>}
        {text.length > limit && (
          <p role="alert">Paste up to 500,000 characters at a time.</p>
        )}
        <small>
          Instant local pre-scan checks counts, percentages, confidence intervals,
          p-values, means, model metrics, and wording offline, then
          passes context to the AI review below. Checking Excel or CSV source data or
          figures too?{" "}
          <a href="/lab?lens=sheet">
            Scan spreadsheets locally in Forensic Lab →
          </a>
        </small>
      </article>

      <section className="card private-ai-card" aria-label="AI manuscript review">
        <div className="private-ai-head">
          <div>
            <h2>
              <Sparkles size={17} /> AI forensic manuscript review
            </h2>
            <p className="private-ai-sub">
              Every mathematical discrepancy an AI proposes is replayed through
              PubBug&apos;s deterministic engine so hallucinated arithmetic gets
              filtered out before you see it.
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
              <Coins size={14} /> PubBug Credits (Managed AI)
            </span>
            <small>Zero setup · Zero retention · Dual-model option</small>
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
              <Plug size={14} /> Your local CLI (Companion)
            </span>
            <small>Claude Code / Codex / Gemini on your machine</small>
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
                onClick={() => setFocus(item.id)}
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
              maxLength={500}
              placeholder="e.g. Check whether Table 2 denominators match the Abstract and CONSORT flow"
              onChange={(e) => setCustomQuestion(e.target.value)}
            />
          </label>
        </div>

        {lane === "byok" && (
          <div className="private-lane-body">
            <p className="custody-banner">
              <ShieldCheck size={15} />{" "}
              <span>
                <b>Zero PubBug server hop:</b> Requests go straight from this browser
                tab to your provider (or local Ollama). Your draft and key never
                touch PubBug servers.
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
                      onChange={(e) => setApiBaseUrl(e.target.value)}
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
                    onChange={(e) => setApiModel(e.target.value)}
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

            <div className="actions">
              <button
                type="button"
                disabled={aiRunning || Boolean(busy) || !hasManuscript}
                onClick={() => void runByokAudit()}
              >
                <Sparkles size={15} /> Run private AI review with{" "}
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
                <b>Zero-retention managed relay:</b> Your draft is processed in
                memory and discarded immediately. PubBug records only your credit
                debit receipt, never your manuscript, filename, or findings.
                Failed runs auto-refund immediately. Shares the same balance as
                Super Paper Validator.
              </span>
            </p>

            {!capabilities.managedAiConfigured && (
              <div className="notice" role="status">
                <b>Managed AI relay is standing by on this deployment.</b> Server
                provider keys have not been attached yet. Once configured, prepaid
                credits unlock instant 1-click single-model and dual-blind reviews
                here.{" "}
                <button
                  type="button"
                  className="journal-link"
                  onClick={() => switchLane("byok")}
                >
                  Run with your own API key or Ollama right now →
                </button>
              </div>
            )}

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
                    onClick={() => setManagedTier(tier.id)}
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
                    <span>Not signed in. Buy as guest or sign in below</span>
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

            <div className="actions">
              <button
                type="button"
                disabled={!canRunManaged}
                onClick={() => void runManagedAudit()}
              >
                <Sparkles size={15} /> Run managed AI review ({requiredCredits}{" "}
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
          </div>
        )}

        {lane === "companion" && (
          <div className="private-lane-body">
            <p className="custody-banner">
              <ShieldCheck size={15} />{" "}
              <span>
                <b>Local machine execution:</b> PubBug Companion bridges your
                browser on <code>127.0.0.1:3976</code> to your installed Claude
                Code, Codex, Gemini CLI, OpenCode, or Antigravity subscription.
                Your draft stays on your laptop.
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
                Open Pre-submission Studio →
              </a>
            </div>
            {companionState === "online" && (
              <p className="byok-ok-note" role="status">
                Local Companion detected
                {companionVersion ? ` (v${companionVersion})` : ""}. Open
                Pre-submission Studio to stream multi-turn CLI reviews and compare
                models side by side.
              </p>
            )}
            {companionState === "offline" && (
              <p className="notice" role="status">
                Local Companion is not running on port 3976 yet. Start it with one
                command below, or switch to{" "}
                <button
                  type="button"
                  className="journal-link"
                  onClick={() => switchLane("byok")}
                >
                  Your own API key
                </button>{" "}
                for zero-install browser AI.
              </p>
            )}
            <pre>npx -y https://pubbug.org/companion.tgz --open</pre>
            <Copy
              label="Copy command"
              value="npx -y https://pubbug.org/companion.tgz --open"
            />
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
                {aiAudit.modelsUsed.join(" + ")} ·{" "}
                {(aiAudit.durationMs / 1000).toFixed(1)}s
              </small>
            </div>
            <h2>AI forensic summary</h2>
            <p style={{ whiteSpace: "pre-line" }}>{aiAudit.summary}</p>
            {aiAudit.crossModel && (
              <div className="notice">
                <strong>Cross-model blind synthesis:</strong>{" "}
                {aiAudit.crossModel.agreementSummary}
              </div>
            )}
            <small>{aiAudit.limitations}</small>
          </article>

          {aiAudit.verifiedMathFindings.length > 0 && (
            <section>
              <h3>
                Deterministically verified math issues (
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
                      <b>Benign explanation tested:</b> {item.benignCheck}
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
                AI triage of deterministic pre-scan flags (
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
                Filtered AI math claims that did not reproduce (
                {aiAudit.rejectedMathClaims.length})
              </summary>
              <p>
                PubBug replayed these AI-proposed calculations deterministically
                and excluded them from verified math issues:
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

      <details>
        <summary>Review notes and manual checks</summary>
        <p>
          Compare sample sizes across the abstract, tables and participant flow.
          Check figure labels against the source files and confirm that exclusions
          and primary outcomes match the protocol.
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
          Includes deterministic checks, AI audit results, and your notes. Keep
          the file private.
        </small>
      </div>
    </div>
  );
}
