"use client";
import { useState } from "react";
import { Check, Copy as CopyIcon } from "lucide-react";
import { MCP_PROMPTS, MCP_RESOURCE_TEMPLATES, MCP_TOOLS } from "@/lib/mcp-tools";
import styles from "./McpConnect.module.css";

type ClientEntry = {
  id: string;
  label: string;
  kind: "cli" | "json" | "url";
  note: string;
  code: string;
  copyLabel: string;
};

const DEFAULT_CLIENT: ClientEntry = {
  id: "claude",
  label: "Claude Code",
  kind: "cli",
  note: "Run in your terminal to add PubBug's remote HTTP MCP server.",
  code: "claude mcp add --transport http pubbug https://pubbug.org/api/mcp",
  copyLabel: "Copy",
};

export const MCP_CLIENTS: readonly ClientEntry[] = [
  DEFAULT_CLIENT,
  {
    id: "codex",
    label: "Codex",
    kind: "cli",
    note: "Run in your terminal to register PubBug in Codex CLI.",
    code: "codex mcp add pubbug --url https://pubbug.org/api/mcp",
    copyLabel: "Copy",
  },
  {
    id: "grok-build",
    label: "Grok Build CLI",
    kind: "cli",
    note: "Run in your terminal to add PubBug to Grok Build CLI (writes to ~/.grok/config.toml).",
    code: "grok mcp add --transport http pubbug https://pubbug.org/api/mcp",
    copyLabel: "Copy",
  },
  {
    id: "cursor",
    label: "Grok Build (Cursor)",
    kind: "json",
    note: "Add to ~/.cursor/mcp.json (or .cursor/mcp.json in a project) for the Grok Build / Cursor desktop IDE.",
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
    id: "claude-desktop",
    label: "Claude Desktop",
    kind: "url",
    note: "In Claude Desktop → Settings → Connectors → Add custom connector, paste this URL (or use npx -y https://pubbug.org/mcp.tgz in claude_desktop_config.json).",
    code: "https://pubbug.org/api/mcp",
    copyLabel: "Copy URL",
  },
  {
    id: "vscode",
    label: "VS Code",
    kind: "json",
    note: "Add to .vscode/mcp.json for GitHub Copilot Agent Mode.",
    code: JSON.stringify(
      {
        servers: {
          pubbug: {
            type: "http",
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
    kind: "url",
    note: "Add a remote HTTP MCP server named pubbug with this endpoint.",
    code: "https://pubbug.org/api/mcp",
    copyLabel: "Copy URL",
  },
  {
    id: "gemini",
    label: "Gemini CLI",
    kind: "cli",
    note: "Run in your terminal to add the remote HTTP MCP server.",
    code: "gemini mcp add --transport http pubbug https://pubbug.org/api/mcp",
    copyLabel: "Copy",
  },
  {
    id: "opencode",
    label: "OpenCode",
    kind: "json",
    note: "Add to your opencode.json configuration.",
    code: JSON.stringify(
      {
        mcp: {
          pubbug: {
            type: "remote",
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
    id: "windsurf",
    label: "Windsurf",
    kind: "json",
    note: "Add to ~/.codeium/windsurf/mcp_config.json.",
    code: JSON.stringify(
      {
        mcpServers: {
          pubbug: {
            serverUrl: "https://pubbug.org/api/mcp",
          },
        },
      },
      null,
      2,
    ),
    copyLabel: "Copy JSON",
  },
  {
    id: "agy",
    label: "Antigravity",
    kind: "cli",
    note: "Run in your terminal to add PubBug to Google Antigravity CLI.",
    code: "agy mcp add --type http pubbug https://pubbug.org/api/mcp",
    copyLabel: "Copy",
  },
] as const;

export function TerminalBlock({
  code,
  copyLabel = "Copy",
  showPrompt = false,
  wrap = false,
}: {
  code: string;
  copyLabel?: string;
  showPrompt?: boolean;
  wrap?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState("");

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setManual("");
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      setManual(code);
    }
  }

  return (
    <div className={styles.terminal}>
      <button
        type="button"
        className={`${styles.copyBtn} ${copied ? styles.copyBtnCopied : ""}`}
        aria-label={copied ? "Copied to clipboard" : copyLabel}
        onClick={() => void handleCopy()}
      >
        {copied ? (
          <Check size={12} aria-hidden="true" />
        ) : (
          <CopyIcon size={12} aria-hidden="true" />
        )}
        <span>{copied ? "Copied" : copyLabel}</span>
      </button>
      <pre
        className={`${styles.terminalPre} ${wrap ? styles.terminalPreWrap : ""}`}
      >
        {showPrompt && (
          <span className={styles.terminalPrompt} aria-hidden="true">
            $
          </span>
        )}
        {code}
      </pre>
      {manual && (
        <div className={styles.manualCopy}>
          <span>Clipboard unavailable. Select and copy below:</span>
          <textarea
            readOnly
            rows={4}
            value={manual}
            onFocus={(e) => e.currentTarget.select()}
          />
          <button
            type="button"
            className={styles.manualCopyClose}
            onClick={() => setManual("")}
          >
            Close
          </button>
        </div>
      )}
    </div>
  );
}

type HandshakeResult =
  | {
      ok: true;
      tools: number;
      prompts: number;
      templates: number;
      version: string;
    }
  | { ok: false; error: string }
  | null;

export function McpConnect({
  variant = "default",
  toolCount = MCP_TOOLS.length,
  promptCount = MCP_PROMPTS.length,
  templateCount = MCP_RESOURCE_TEMPLATES.length,
}: {
  variant?: "default" | "workbench";
  toolCount?: number;
  promptCount?: number;
  templateCount?: number;
}) {
  const [activeId, setActiveId] = useState<string>(DEFAULT_CLIENT.id);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<HandshakeResult>(null);
  const current: ClientEntry =
    MCP_CLIENTS.find((c) => c.id === activeId) ?? DEFAULT_CLIENT;
  const isWorkbench = variant === "workbench";

  async function runHandshakeTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const initRes = await fetch("/api/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-11-25",
            capabilities: {},
            clientInfo: { name: "pubbug-browser-check", version: "1.0.0" },
          },
        }),
      });
      if (!initRes.ok) {
        throw Error(`initialize returned HTTP ${initRes.status}`);
      }
      const initData = (await initRes.json()) as {
        result?: { protocolVersion?: string };
      };
      const [toolsRes, promptsRes, templatesRes] = await Promise.all([
        fetch("/api/mcp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 2,
            method: "tools/list",
            params: {},
          }),
        }),
        fetch("/api/mcp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 3,
            method: "prompts/list",
            params: {},
          }),
        }),
        fetch("/api/mcp", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 4,
            method: "resources/templates/list",
            params: {},
          }),
        }),
      ]);
      const toolsJson = (await toolsRes.json()) as {
        result?: { tools?: unknown[] };
      };
      const promptsJson = (await promptsRes.json()) as {
        result?: { prompts?: unknown[] };
      };
      const templatesJson = (await templatesRes.json()) as {
        result?: { resourceTemplates?: unknown[] };
      };
      setTestResult({
        ok: true,
        tools: toolsJson.result?.tools?.length ?? 0,
        prompts: promptsJson.result?.prompts?.length ?? 0,
        templates: templatesJson.result?.resourceTemplates?.length ?? 0,
        version: initData.result?.protocolVersion || "2025-06-18",
      });
    } catch (e) {
      setTestResult({
        ok: false,
        error: e instanceof Error ? e.message : "MCP check failed.",
      });
    } finally {
      setTesting(false);
    }
  }

  const step2Heading =
    current.kind === "cli" ? "2. Run in your terminal" : "2. Add to config";

  const statusPill = testResult ? (
    testResult.ok ? (
      <span
        role="status"
        className={`${styles.statusPill} ${styles.statusPillOk}`}
      >
        <span
          className={`${styles.statusDot} ${styles.statusDotOk}`}
          aria-hidden="true"
        />
        200 OK · {testResult.tools} tools · {testResult.prompts} prompts ·{" "}
        {testResult.templates} URI templates
      </span>
    ) : (
      <span
        role="status"
        className={`${styles.statusPill} ${styles.statusPillErr}`}
      >
        <span
          className={`${styles.statusDot} ${styles.statusDotErr}`}
          aria-hidden="true"
        />
        {testResult.error}
      </span>
    )
  ) : (
    <span role="status" className={styles.statusPill}>
      {testing
        ? "Checking live endpoint…"
        : `${toolCount} tools · ${promptCount} prompts · ${templateCount} URI templates`}
    </span>
  );

  const clientControls = (
    <div className={styles.stepGroup}>
      {isWorkbench && <p className={styles.stepLabel}>1. Choose your client</p>}
      <div className={styles.clientGrid} role="tablist" aria-label="MCP client">
        {MCP_CLIENTS.map((client) => {
          const active = client.id === activeId;
          return (
            <button
              key={client.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`${styles.clientPill} ${active ? styles.clientPillActive : ""}`}
              onClick={() => setActiveId(client.id)}
            >
              {active && <span className={styles.clientDot} aria-hidden="true" />}
              {client.label}
            </button>
          );
        })}
      </div>
    </div>
  );

  const snippetBlock = (
    <div className={styles.stepGroup}>
      {isWorkbench && <p className={styles.stepLabel}>{step2Heading}</p>}
      <TerminalBlock
        code={current.code}
        copyLabel={current.copyLabel}
        showPrompt={current.kind === "cli"}
      />
      <p className={styles.note}>{current.note}</p>
    </div>
  );

  if (isWorkbench) {
    return (
      <div className={styles.workbench}>
        <div className={styles.body}>
          {clientControls}
          {snippetBlock}
        </div>
        <div className={styles.footerBar}>
          <p className={styles.stepLabel}>3. Verify live handshake</p>
          <div className={styles.footerControls}>
            <button
              type="button"
              className={styles.testBtn}
              disabled={testing}
              onClick={() => void runHandshakeTest()}
            >
              {testing ? "Testing…" : "Test endpoint"}
            </button>
            {statusPill}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.root}>
      {clientControls}
      {snippetBlock}
      <div className={`${styles.footerControls} ${styles.footerStandalone}`}>
        <button
          type="button"
          className={styles.testBtn}
          disabled={testing}
          onClick={() => void runHandshakeTest()}
        >
          {testing ? "Testing…" : "Test endpoint"}
        </button>
        {statusPill}
      </div>
    </div>
  );
}
