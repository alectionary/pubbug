"use client";
import { useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Download,
  KeyRound,
  Plug,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Trash2,
} from "lucide-react";
import { repo } from "@/lib/proof";
import {
  BYOK_PROVIDERS,
  getByokMeta,
  testByokConnection,
  type ByokConfig,
  type ByokProvider,
} from "@/lib/byok";
import {
  BUNDLED_MODEL_MANIFEST,
  resolveCliCompatibility,
  type ModelManifest,
} from "@/lib/model-manifest";
import { PROVIDER_NAMES, type CliProvider, type Provider } from "@/lib/studio";
import { Copy } from "../Submit";
import styles from "./ConnectPanel.module.css";

export type CliDiagnostic = {
  ready: boolean;
  installed: boolean;
  authMethod?: string | undefined;
  version?: string | undefined;
  detail: string;
};

export type ConnectTab = "companion" | "api" | "mcp";

const CORE_CLIS: readonly CliProvider[] = [
  "codex",
  "claude",
  "gemini",
  "grok",
  "opencode",
  "agy",
];

const COMPANION_CMD = "npx -y https://pubbug.org/companion.tgz --open";

const MCP_CLIENTS = [
  {
    id: "claude",
    label: "Claude Code",
    prompt: true,
    note: "Run in your terminal to add PubBug's remote HTTP MCP server.",
    code: "claude mcp add --transport http pubbug https://pubbug.org/api/mcp",
    copyLabel: "Copy",
  },
  {
    id: "codex",
    label: "Codex",
    prompt: true,
    note: "Run in your terminal to register PubBug in Codex CLI.",
    code: "codex mcp add pubbug --url https://pubbug.org/api/mcp",
    copyLabel: "Copy",
  },
  {
    id: "grok-build",
    label: "Grok Build CLI",
    prompt: true,
    note: "Run in your terminal to register PubBug in Grok Build CLI.",
    code: "grok mcp add --transport http pubbug https://pubbug.org/api/mcp",
    copyLabel: "Copy",
  },
  {
    id: "cursor",
    label: "Grok Build (Cursor)",
    prompt: false,
    note: "Add to ~/.cursor/mcp.json (or .cursor/mcp.json in a project) for the Grok Build / Cursor IDE.",
    code: JSON.stringify(
      {
        mcpServers: {
          pubbug: {
            url: "https://pubbug.org/api/mcp",
          },
        },
      },
      null,
      2,
    ),
    copyLabel: "Copy JSON",
  },
  {
    id: "t3",
    label: "T3 Code",
    prompt: false,
    note: "Add a remote HTTP MCP server named pubbug with this endpoint.",
    code: "https://pubbug.org/api/mcp",
    copyLabel: "Copy URL",
  },
  {
    id: "agy",
    label: "Antigravity",
    prompt: true,
    note: "Run in your terminal to register PubBug's remote MCP endpoint.",
    code: "agy mcp add --type http pubbug https://pubbug.org/api/mcp",
    copyLabel: "Copy",
  },
] as const;

type McpClientId = (typeof MCP_CLIENTS)[number]["id"];

export function ConnectPanel({
  initialTab = "companion",
  initialAgent,
  windows,
  pending,
  companionOnline,
  companionVersion,
  cliDiagnostics,
  byokConfigs,
  onTryConnect,
  onDetectCompanion,
  onPairWithCode,
  onSaveByok,
  onRemoveByok,
  manifest = BUNDLED_MODEL_MANIFEST,
}: {
  initialTab?: ConnectTab | undefined;
  initialAgent?: Provider | undefined;
  windows: boolean;
  pending: boolean;
  companionOnline: boolean | null;
  companionVersion: number | null;
  cliDiagnostics: Partial<Record<CliProvider, CliDiagnostic>>;
  byokConfigs: Partial<Record<ByokProvider, ByokConfig>>;
  onTryConnect: () => void;
  onDetectCompanion?: (() => void) | undefined;
  onPairWithCode: (code: string) => Promise<string | null>;
  onSaveByok: (config: ByokConfig) => void;
  onRemoveByok: (provider: ByokProvider) => void;
  manifest?: ModelManifest | undefined;
}) {
  const [tab, setTab] = useState<ConnectTab>(initialTab);
  const [pairCode, setPairCode] = useState("");
  const [pairBusy, setPairBusy] = useState(false);
  const [pairState, setPairState] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const [apiProvider, setApiProvider] = useState<ByokProvider>("openai");
  const existing = byokConfigs[apiProvider];
  const meta = getByokMeta(apiProvider);
  const [apiKey, setApiKey] = useState(existing?.apiKey || "");
  const [apiModel, setApiModel] = useState(existing?.model || meta.defaultModel);
  const [apiBaseUrl, setApiBaseUrl] = useState(
    existing?.baseUrl || meta.defaultBaseUrl || "",
  );
  const [apiPersist, setApiPersist] = useState(existing?.persist ?? false);
  const [apiTesting, setApiTesting] = useState(false);
  const [apiStatus, setApiStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [mcpClientId, setMcpClientId] = useState<McpClientId>("claude");

  function selectApiProvider(next: ByokProvider) {
    setApiProvider(next);
    const saved = byokConfigs[next];
    const nextMeta = getByokMeta(next);
    setApiKey(saved?.apiKey || "");
    setApiModel(saved?.model || nextMeta.defaultModel);
    setApiBaseUrl(saved?.baseUrl || nextMeta.defaultBaseUrl || "");
    setApiPersist(saved?.persist ?? false);
    setApiStatus(null);
  }

  async function handlePairSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = pairCode.replace(/\s+/g, "");
    if (!cleaned) return;
    setPairBusy(true);
    setPairState(null);
    const err = await onPairWithCode(cleaned);
    setPairBusy(false);
    if (err) {
      setPairState({ kind: "err", text: err });
    } else {
      setPairCode("");
      setPairState({ kind: "ok", text: "Connected directly to local companion." });
    }
  }

  async function handleApiConnect(testFirst: boolean) {
    setApiStatus(null);
    const config: ByokConfig = {
      provider: apiProvider,
      apiKey: apiKey.trim(),
      model: apiModel.trim() || meta.defaultModel,
      ...(apiProvider === "custom" ? { baseUrl: apiBaseUrl.trim() || meta.defaultBaseUrl } : {}),
      persist: apiPersist,
    };
    if (meta.requiresKey && !config.apiKey) {
      setApiStatus({ kind: "err", text: `Enter your ${meta.label} key first.` });
      return;
    }
    if (testFirst) {
      setApiTesting(true);
      const res = await testByokConnection(config);
      setApiTesting(false);
      if (!res.ok) {
        setApiStatus({ kind: "err", text: res.error });
        return;
      }
      onSaveByok(config);
      setApiStatus({
        kind: "ok",
        text: `Connected to ${meta.label} (${res.model}). Ready to audit.`,
      });
      return;
    }
    onSaveByok(config);
    setApiStatus({
      kind: "ok",
      text: `Saved ${meta.label} (${config.model}) in this browser.`,
    });
  }

  const savedApiList = BYOK_PROVIDERS.filter((p) => Boolean(byokConfigs[p.id]));
  const hasDiagnostics = Object.keys(cliDiagnostics).length > 0;
  const visibleClis: readonly CliProvider[] =
    cliDiagnostics.acp?.installed || cliDiagnostics.acp?.ready
      ? [...CORE_CLIS, "acp"]
      : CORE_CLIS;
  const activeMcp =
    MCP_CLIENTS.find((c) => c.id === mcpClientId) ?? MCP_CLIENTS[0];
  const isMultilineMcp = activeMcp.code.includes("\n");
  const isOnline = companionOnline === true;
  const orderedPlatforms: readonly ("Mac" | "Windows")[] = windows
    ? ["Windows", "Mac"]
    : ["Mac", "Windows"];

  return (
    <div className={`studio-connect ${styles.panel}`}>
      <div className={styles.header}>
        <div className={styles.tablist} role="tablist" aria-label="Agent connection method">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "companion"}
            className={styles.tab}
            onClick={() => setTab("companion")}
          >
            <Plug size={13} aria-hidden="true" />
            Local Companion
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "api"}
            className={styles.tab}
            onClick={() => setTab("api")}
          >
            <KeyRound size={13} aria-hidden="true" />
            Browser API Key
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "mcp"}
            className={styles.tab}
            onClick={() => setTab("mcp")}
          >
            <Terminal size={13} aria-hidden="true" />
            Remote MCP
          </button>
        </div>

        <div className={styles.headerRight}>
          <span
            role="status"
            className={`${styles.statusPill} ${isOnline ? styles.statusPillOnline : ""}`}
          >
            <span
              className={`${styles.statusDot} ${isOnline ? styles.statusDotOnline : ""}`}
              aria-hidden="true"
            />
            {isOnline
              ? `Companion v${companionVersion ?? "1.1"} · Ready`
              : "Companion offline · Port 3976"}
          </span>
          <button
            type="button"
            className={styles.detectBtn}
            onClick={onDetectCompanion ?? onTryConnect}
          >
            <RefreshCw size={12.5} aria-hidden="true" />
            Detect
          </button>
        </div>
      </div>

      {tab === "companion" && (
        <div className={styles.split}>
          <div className={styles.col}>
            <p className={styles.kicker}>Install or launch locally</p>
            <strong className={styles.heading}>
              {pending
                ? 'Choose "Connect this tab" in the local approval window.'
                : initialAgent
                  ? `Connect ${PROVIDER_NAMES[initialAgent]}`
                  : "Connect your local coding CLIs"}
            </strong>
            <p className={styles.lead}>
              Works with signed-in Codex, Claude Code, Gemini CLI, Grok Build, OpenCode, and Antigravity.
            </p>

            <div className={`companion-downloads ${styles.downloads}`}>
              {orderedPlatforms.map((platform, index) => (
                <div key={platform} className={styles.downloadOption}>
                  <a
                    className={index === 0 ? styles.dlPrimary : styles.dlSecondary}
                    href={
                      repo +
                      "/releases/download/" +
                      (platform === "Windows"
                        ? "windows-v1.1.0/PubBug-Setup.exe"
                        : "companion-v1.1.0/PubBug-Companion.dmg")
                    }
                  >
                    <Download size={14} aria-hidden="true" />
                    Download for {platform}
                  </a>
                  <span className={styles.dlMeta}>
                    {platform === "Windows" ? (
                      <>
                        Win 10/11 · Unsigned ·{" "}
                        <a href={repo + "/releases/tag/windows-v1.1.0"}>
                          SHA-256 <ArrowUpRight size={11} aria-hidden="true" style={{ display: "inline", verticalAlign: "-1px" }} />
                        </a>
                      </>
                    ) : (
                      "macOS 14+ · Signed & notarized"
                    )}
                  </span>
                </div>
              ))}
            </div>

            <p className={styles.publisherNote}>
              Windows may show &ldquo;Unknown publisher&rdquo; because the installer is unsigned.
            </p>

            <div className={styles.terminalWrap}>
              <div className={styles.terminal}>
                <code className={styles.terminalCode}>
                  <span className={styles.terminalPrompt} aria-hidden="true">$</span>
                  {COMPANION_CMD}
                </code>
                <div className={styles.terminalActions}>
                  <Copy label="Copy" value={COMPANION_CMD} />
                </div>
              </div>
              <div className={styles.captionRow}>
                <span>Pairs automatically via local URL fragment</span>
                <a href={repo + "/tree/main/companion"}>
                  Source &amp; guide <ArrowUpRight size={11} aria-hidden="true" style={{ display: "inline", verticalAlign: "-1px" }} />
                </a>
              </div>
            </div>
          </div>

          <div className={`${styles.col} ${styles.colRight}`}>
            <p className={styles.kicker}>Pair without popups</p>

            <form onSubmit={(e) => void handlePairSubmit(e)} className={styles.pairForm}>
              <label htmlFor="studio-pair-code" className={styles.pairLabel}>
                6-digit pairing code
              </label>
              <div className={styles.pairRow}>
                <input
                  id="studio-pair-code"
                  className={styles.pairInput}
                  inputMode="numeric"
                  maxLength={8}
                  placeholder="482 913"
                  value={pairCode}
                  onChange={(e) => setPairCode(e.target.value)}
                />
                <button
                  type="submit"
                  className={styles.pairBtn}
                  disabled={pairBusy || !pairCode.trim()}
                >
                  {pairBusy ? "Pairing…" : "Pair"}
                </button>
              </div>
              {pairState && (
                <p
                  role="status"
                  className={`${styles.pairFeedback} ${pairState.kind === "ok" ? styles.pairFeedbackOk : styles.pairFeedbackErr}`}
                >
                  {pairState.text}
                </p>
              )}
            </form>

            <div className={styles.cliGrid} aria-label="Supported local CLIs">
              {visibleClis.map((cli) => {
                const diag = cliDiagnostics[cli];
                const isReady = Boolean(diag?.ready);
                const needsLogin = Boolean(diag?.installed && !diag?.ready);
                return (
                  <span
                    key={cli}
                    className={`${styles.cliChip} ${isReady ? styles.cliChipReady : needsLogin ? styles.cliChipWarn : ""}`}
                    title={
                      diag
                        ? `${diag.version ? `v${diag.version} · ` : ""}${diag.detail}`
                        : undefined
                    }
                  >
                    <span
                      className={`${styles.cliDot} ${isReady ? styles.cliDotReady : needsLogin ? styles.cliDotWarn : ""}`}
                      aria-hidden="true"
                    />
                    {PROVIDER_NAMES[cli]}
                    {diag
                      ? isReady
                        ? " · Ready"
                        : needsLogin
                          ? " · Login"
                          : ""
                      : ""}
                  </span>
                );
              })}
            </div>

            {hasDiagnostics && (
              <ul className={styles.cliDetails}>
                {visibleClis.map((cli) => {
                  const diag = cliDiagnostics[cli];
                  if (!diag) return null;
                  const compat = diag.version
                    ? resolveCliCompatibility(manifest, cli, diag.version)
                    : null;
                  const showCompat =
                    compat &&
                    (compat.status === "broken" ||
                      compat.status === "unsupported" ||
                      compat.status === "graceful");
                  if (!diag.installed && !showCompat) return null;
                  return (
                    <li key={cli} className={styles.cliDetailItem}>
                      <div className={styles.cliDetailTop}>
                        <span className={styles.cliDetailName}>{PROVIDER_NAMES[cli]}</span>
                        {diag.version && (
                          <span className={styles.cliDetailVer}>v{diag.version}</span>
                        )}
                      </div>
                      <span className={styles.cliDetailMsg}>{diag.detail}</span>
                      {showCompat && (
                        <span
                          className={`${styles.compatPill} ${compat.status === "graceful" ? styles.compatWarn : styles.compatErr}`}
                        >
                          {compat.status === "graceful"
                            ? "Update recommended"
                            : "Update required"}
                          {compat.recommendedRange ? ` (${compat.recommendedRange})` : ""}
                        </span>
                      )}
                      {showCompat && compat.message && (
                        <span className={styles.cliDetailMsg}>{compat.message}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {hasDiagnostics && !cliDiagnostics.acp?.installed && !cliDiagnostics.acp?.ready && (
              <p className={styles.acpHint}>
                Set <code>PUBBUG_ACP_CMD</code> before starting Companion to attach any ACP-compatible agent.
              </p>
            )}

            <button
              type="button"
              className={styles.fallbackLink}
              onClick={() => setTab("api")}
            >
              Can&apos;t install? Use Browser API Key
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {tab === "api" && (
        <div className={styles.splitApi}>
          <div className={styles.col}>
            <p className={styles.kicker}>Bring your own key</p>
            <strong className={styles.heading}>Connect directly with an API key or Ollama</strong>

            <div className={styles.providerPills} role="group" aria-label="API provider">
              {BYOK_PROVIDERS.map((p) => {
                const configured = Boolean(byokConfigs[p.id]);
                const active = apiProvider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`${styles.providerPill} ${active ? styles.providerPillActive : ""}`}
                    onClick={() => selectApiProvider(p.id)}
                  >
                    {configured && <Check size={12} aria-hidden="true" />}
                    {p.shortLabel}
                  </button>
                );
              })}
            </div>

            <div className={styles.apiForm}>
              {apiProvider === "custom" && (
                <label className={styles.fieldLabel}>
                  OpenAI-compatible base URL
                  <input
                    type="url"
                    className={styles.fieldInput}
                    value={apiBaseUrl}
                    onChange={(e) => setApiBaseUrl(e.target.value)}
                    placeholder="http://127.0.0.1:11434/v1"
                  />
                </label>
              )}

              <div className={styles.fieldRow}>
                <label className={styles.fieldLabel}>
                  {meta.requiresKey ? `${meta.label} key` : "API key (optional)"}
                  <input
                    type="password"
                    autoComplete="off"
                    className={styles.fieldInput}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={meta.keyPlaceholder}
                  />
                </label>
                <label className={styles.fieldLabel}>
                  Model
                  <input
                    list={`byok-models-${apiProvider}`}
                    className={styles.fieldInput}
                    value={apiModel}
                    onChange={(e) => setApiModel(e.target.value)}
                    placeholder={meta.defaultModel}
                  />
                  <datalist id={`byok-models-${apiProvider}`}>
                    {meta.models.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </datalist>
                </label>
              </div>
              <span className={styles.fieldHint}>{meta.keyHint}</span>

              <label className={styles.rememberLabel}>
                <input
                  type="checkbox"
                  checked={apiPersist}
                  onChange={(e) => setApiPersist(e.target.checked)}
                />
                <span>Remember key on this device (unchecked clears on tab close)</span>
              </label>

              <div className={styles.btnRow}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  disabled={apiTesting}
                  onClick={() => void handleApiConnect(true)}
                >
                  {apiTesting ? "Testing…" : `Test & connect ${meta.shortLabel}`}
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={apiTesting}
                  onClick={() => void handleApiConnect(false)}
                >
                  Save without testing
                </button>
              </div>

              {apiStatus && (
                <p
                  role="status"
                  className={`${styles.statusNote} ${apiStatus.kind === "err" ? styles.statusNoteErr : styles.statusNoteOk}`}
                >
                  {apiStatus.text}
                </p>
              )}
            </div>
          </div>

          <div className={`${styles.col} ${styles.colRight}`}>
            <div className={styles.privacyCard}>
              <div className={styles.privacyTitle}>
                <ShieldCheck size={15} aria-hidden="true" style={{ color: "var(--ok)" }} />
                Direct from your browser
              </div>
              <ul className={styles.privacyList}>
                <li>
                  <Check size={13} className={styles.privacyCheck} aria-hidden="true" />
                  <span>Zero download. Works on locked-down and university laptops.</span>
                </li>
                <li>
                  <Check size={13} className={styles.privacyCheck} aria-hidden="true" />
                  <span>Requests go straight from your browser to your provider.</span>
                </li>
                <li>
                  <Check size={13} className={styles.privacyCheck} aria-hidden="true" />
                  <span>API keys and manuscript text never touch PubBug servers.</span>
                </li>
              </ul>
            </div>

            {savedApiList.length > 0 && (
              <div className={styles.savedList}>
                <p className={styles.savedHeading}>Active browser API connections</p>
                <ul className={styles.savedItems}>
                  {savedApiList.map((p) => {
                    const cfg = byokConfigs[p.id];
                    return (
                      <li key={p.id} className={styles.savedItem}>
                        <div className={styles.savedMeta}>
                          <span className={styles.savedName}>
                            {p.shortLabel} · {cfg?.model}
                          </span>
                          <span className={styles.savedScope}>
                            {cfg?.persist ? "Saved on device" : "This tab only"}
                          </span>
                        </div>
                        <button
                          type="button"
                          className={styles.removeBtn}
                          onClick={() => onRemoveByok(p.id)}
                        >
                          <Trash2 size={11.5} aria-hidden="true" />
                          Remove
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "mcp" && (
        <div className={styles.mcpBody}>
          <div className={styles.mcpTopRow}>
            <div>
              <p className={styles.kicker}>Remote Streamable HTTP MCP</p>
              <strong className={styles.heading}>Bring your own agent to PubBug</strong>
              <p className={styles.lead} style={{ marginTop: 4 }}>
                No companion app or API key needed. When your agent finishes an audit, it calls <code>handoff_review</code> and returns a 1-click link back into Studio.
              </p>
            </div>
            <div className={styles.mcpClients} role="group" aria-label="MCP client">
              {MCP_CLIENTS.map((client) => (
                <button
                  key={client.id}
                  type="button"
                  className={`${styles.providerPill} ${mcpClientId === client.id ? styles.providerPillActive : ""}`}
                  onClick={() => setMcpClientId(client.id)}
                >
                  {client.label}
                </button>
              ))}
            </div>
          </div>

          <div className={styles.terminalWrap}>
            {isMultilineMcp ? (
              <div className={styles.terminalPreWrap}>
                <pre className={styles.terminalPre}>{activeMcp.code}</pre>
                <div className={styles.terminalCopyFloat}>
                  <Copy label={activeMcp.copyLabel} value={activeMcp.code} />
                </div>
              </div>
            ) : (
              <div className={styles.terminal}>
                <code className={styles.terminalCode}>
                  {activeMcp.prompt && (
                    <span className={styles.terminalPrompt} aria-hidden="true">$</span>
                  )}
                  {activeMcp.code}
                </code>
                <div className={styles.terminalActions}>
                  <Copy label={activeMcp.copyLabel} value={activeMcp.code} />
                </div>
              </div>
            )}
          </div>

          <div className={styles.mcpFooter}>
            <p className={styles.mcpNote}>{activeMcp.note}</p>
            <a className={styles.mcpAllLink} href="/agents">
              All 10 client setups &amp; live tester
              <ArrowRight size={13} aria-hidden="true" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
