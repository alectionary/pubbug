"use client";
import { useState } from "react";
import { Check, KeyRound, Plug, RefreshCw, Terminal, Trash2 } from "lucide-react";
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
import { CLI_PROVIDERS, PROVIDER_NAMES, type CliProvider, type Provider } from "@/lib/studio";
import { Copy } from "../Submit";

export type CliDiagnostic = {
  ready: boolean;
  installed: boolean;
  authMethod?: string | undefined;
  version?: string | undefined;
  detail: string;
};

export type ConnectTab = "companion" | "api" | "mcp";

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
  const [pairMsg, setPairMsg] = useState("");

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
    setPairMsg("");
    const err = await onPairWithCode(cleaned);
    setPairBusy(false);
    if (err) {
      setPairMsg(err);
    } else {
      setPairCode("");
      setPairMsg("Connected directly to local companion.");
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

  return (
    <div className="studio-connect">
      <div className="mcp-client-tabs" role="tablist" aria-label="Agent connection method">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "companion"}
          className={tab === "companion" ? "active" : ""}
          onClick={() => setTab("companion")}
        >
          <Plug size={13} /> Local Companion (CLIs)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "api"}
          className={tab === "api" ? "active" : ""}
          onClick={() => setTab("api")}
        >
          <KeyRound size={13} /> Browser API Key (No Install)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "mcp"}
          className={tab === "mcp" ? "active" : ""}
          onClick={() => setTab("mcp")}
        >
          <Terminal size={13} /> Connect via MCP
        </button>
      </div>

      {tab === "companion" && (
        <div>
          <strong>
            {pending
              ? 'Choose "Connect this tab" in the local approval window.'
              : initialAgent
                ? "Connect " + PROVIDER_NAMES[initialAgent]
                : "Connect Codex, Claude Code, Gemini CLI, OpenCode, or Antigravity"}
          </strong>
          {companionOnline === false && (
            <p className="notice" role="status">
              Local companion is not running on port 3976 yet. Open PubBug Companion below, run the terminal command, or switch to{" "}
              <button
                type="button"
                className="journal-link"
                onClick={() => setTab("api")}
              >
                Browser API Key (No Install)
              </button>
              .
            </p>
          )}
          {companionOnline === true && (
            <p className="notice" role="status">
              Local companion detected{companionVersion ? ` (v${companionVersion})` : ""}. Click{" "}
              <b>Connect agents</b> or enter your 6-digit pairing code below (no popup needed).
            </p>
          )}
          <p>
            Install and open PubBug Companion for Mac or Windows, or start it with one terminal command.
            Works with Codex (ChatGPT or API key), Claude Code (subscription or API key), Gemini CLI, OpenCode, and Antigravity.
          </p>
          <div className="companion-downloads">
            {(windows ? ["Windows", "Mac"] : ["Mac", "Windows"]).map(
              (platform, index) => (
                <div key={platform}>
                  <a
                    className={index === 0 ? "cta" : "run"}
                    href={
                      repo +
                      "/releases/download/" +
                      (platform === "Windows"
                        ? "windows-v1.1.0/PubBug-Setup.exe"
                        : "companion-v1.1.0/PubBug-Companion.dmg")
                    }
                  >
                    Download for {platform}
                  </a>
                  <small>
                    {platform === "Windows"
                      ? "Windows 10 or 11 · x64"
                      : "macOS 14+ · Apple silicon and Intel"}
                  </small>
                </div>
              ),
            )}
          </div>
          <small>
            Windows may show "Unknown publisher" because the installer is unsigned.{" "}
            <a href={repo + "/releases/tag/windows-v1.1.0"}>
              Check the release and SHA-256
            </a>
            . Can't run installers on this machine? Use the{" "}
            <button type="button" className="journal-link" onClick={() => setTab("api")}>
              Browser API Key
            </button>{" "}
            tab instead.
          </small>

          <form onSubmit={(e) => void handlePairSubmit(e)} className="pair-code-row">
            <label htmlFor="studio-pair-code">Pair without popups (6-digit code)</label>
            <div className="search" style={{ marginTop: 6, maxWidth: 380 }}>
              <input
                id="studio-pair-code"
                inputMode="numeric"
                maxLength={8}
                placeholder="e.g. 482913"
                value={pairCode}
                onChange={(e) => setPairCode(e.target.value)}
              />
              <button disabled={pairBusy || !pairCode.trim()}>
                {pairBusy ? "Pairing…" : "Pair"}
              </button>
              <button type="button" className="run" onClick={onDetectCompanion ?? onTryConnect}>
                <RefreshCw size={13} /> Detect
              </button>
            </div>
            {pairMsg && <small role="status">{pairMsg}</small>}
          </form>

          {Object.keys(cliDiagnostics).length > 0 && (
            <div className="cli-diag-list">
              <small>Detected local CLIs</small>
              <ul>
                {CLI_PROVIDERS.map((cli) => {
                  const diag = cliDiagnostics[cli];
                  if (!diag) return null;
                  if (cli === "acp" && !diag.installed && !diag.ready) return null;
                  const compat = diag.version
                    ? resolveCliCompatibility(manifest, cli, diag.version)
                    : null;
                  const showCompat =
                    compat &&
                    (compat.status === "broken" ||
                      compat.status === "unsupported" ||
                      compat.status === "graceful");
                  return (
                    <li key={cli}>
                      <span className={diag.ready ? "pill pill-verified" : "pill pill-muted"}>
                        {PROVIDER_NAMES[cli]} · {diag.ready ? "Ready" : diag.installed ? "Needs login" : "Not installed"}
                      </span>
                      <small>
                        {diag.version ? `v${diag.version} · ` : ""}
                        {diag.detail}
                      </small>
                      {showCompat && (
                        <>
                          <span
                            className={
                              compat.status === "graceful"
                                ? "pill pill-challenge"
                                : "pill pill-retracted"
                            }
                          >
                            {compat.status === "graceful"
                              ? "Update recommended"
                              : "Update required"}
                            {compat.recommendedRange ? ` (${compat.recommendedRange})` : ""}
                          </span>
                          {compat.message && <small>{compat.message}</small>}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
              {!cliDiagnostics.acp?.installed && !cliDiagnostics.acp?.ready && (
                <small style={{ marginTop: 8, fontWeight: 400 }}>
                  Set <code>PUBBUG_ACP_CMD</code> before starting Companion to connect any ACP-compatible local agent.
                </small>
              )}
            </div>
          )}

          <details open={pending || companionOnline === false}>
            <summary>Terminal setup and connection help</summary>
            <p>
              With Node 22.13+ and any signed-in CLI (Codex, Claude Code, Gemini CLI, OpenCode, or Antigravity), run this one command to open Studio already paired:
            </p>
            <pre>npx -y https://pubbug.org/companion.tgz --open</pre>
            <Copy
              label="Copy command"
              value="npx -y https://pubbug.org/companion.tgz --open"
            />
            <p>
              <code>--open</code> launches Studio with a single-use local fragment that pairs automatically (never sent to any server). You can also enter the 6-digit code above or click <b>Connect agents</b>.
            </p>
            <a href={repo + "/tree/main/companion"}>
              Source and installation guide
            </a>
          </details>
        </div>
      )}

      {tab === "api" && (
        <div className="byok-panel">
          <strong>Connect directly with an API key or local Ollama server</strong>
          <p>
            Zero download, works on every OS and university laptop. Requests go{" "}
            <b>directly from your browser</b> to your provider. Your API key and manuscript text never touch PubBug's servers.
          </p>

          <div className="byok-provider-grid">
            {BYOK_PROVIDERS.map((p) => {
              const configured = Boolean(byokConfigs[p.id]);
              return (
                <button
                  key={p.id}
                  type="button"
                  className={apiProvider === p.id ? "chip-btn active" : "chip-btn"}
                  onClick={() => selectApiProvider(p.id)}
                >
                  {configured && <Check size={12} />}
                  {p.shortLabel}
                </button>
              );
            })}
          </div>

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
              {meta.requiresKey ? `${meta.label} key` : "API key (optional for Ollama)"}
              <input
                type="password"
                autoComplete="off"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={meta.keyPlaceholder}
              />
              <small>{meta.keyHint}</small>
            </label>
            <label>
              Model
              <input
                list={`byok-models-${apiProvider}`}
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
            <label className="byok-remember">
              <input
                type="checkbox"
                checked={apiPersist}
                onChange={(e) => setApiPersist(e.target.checked)}
              />
              <span>Remember key on this device (unchecked = cleared when you close this tab)</span>
            </label>
            <div className="actions">
              <button
                type="button"
                disabled={apiTesting}
                onClick={() => void handleApiConnect(true)}
              >
                {apiTesting ? "Testing connection…" : `Test & connect ${meta.shortLabel}`}
              </button>
              <button
                type="button"
                className="run"
                disabled={apiTesting}
                onClick={() => void handleApiConnect(false)}
              >
                Save without testing
              </button>
            </div>
            {apiStatus && (
              <p
                role="status"
                className={apiStatus.kind === "err" ? "notice" : "byok-ok-note"}
              >
                {apiStatus.text}
              </p>
            )}
          </div>

          {savedApiList.length > 0 && (
            <div className="cli-diag-list">
              <small>Active browser API connections</small>
              <ul>
                {savedApiList.map((p) => {
                  const cfg = byokConfigs[p.id];
                  return (
                    <li key={p.id}>
                      <span className="pill pill-verified">
                        {p.shortLabel} · {cfg?.model}
                      </span>
                      <small>{cfg?.persist ? "Saved on device" : "This tab only"}</small>
                      <button
                        type="button"
                        className="chip-btn danger-chip"
                        onClick={() => onRemoveByok(p.id)}
                      >
                        <Trash2 size={11} /> Remove
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      {tab === "mcp" && (
        <div>
          <strong>Bring your own agent to PubBug via Remote MCP</strong>
          <p>
            Already use Claude Code, Codex, Cursor, Claude Desktop, T3 Code, Gemini CLI, or OpenCode?
            Connect it directly to PubBug's remote MCP server, with no companion app or API key needed.
            When your agent finishes an audit, it calls <code>handoff_review</code> and gives you a 1-click link back into Audit Studio or Contribute.
          </p>
          <pre>https://pubbug.org/api/mcp</pre>
          <div className="actions">
            <Copy label="Copy MCP URL" value="https://pubbug.org/api/mcp" />
            <a className="run" href="/agents">
              All client setups &amp; live tester
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
