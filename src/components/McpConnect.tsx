"use client";
import { useState } from "react";
import { Copy } from "./Submit";

const CLIENTS = [
  {
    id: "claude",
    label: "Claude Code",
    note: "Run in your terminal to add the remote HTTP MCP server.",
    code: "claude mcp add --transport http pubbug https://pubbug.org/api/mcp",
    copyLabel: "Copy command",
  },
  {
    id: "codex",
    label: "Codex",
    note: "Run in your terminal to register PubBug in Codex CLI.",
    code: "codex mcp add pubbug --url https://pubbug.org/api/mcp",
    copyLabel: "Copy command",
  },
  {
    id: "t3",
    label: "T3 Code",
    note: "Add a remote HTTP MCP server named pubbug with this endpoint.",
    code: "https://pubbug.org/api/mcp",
    copyLabel: "Copy URL",
  },
  {
    id: "agy",
    label: "Antigravity",
    note: "Run in your terminal to add PubBug to Google Antigravity CLI.",
    code: "agy mcp add --type http pubbug https://pubbug.org/api/mcp",
    copyLabel: "Copy command",
  },
  {
    id: "gemini",
    label: "Gemini CLI",
    note: "Run in your terminal to add the remote HTTP MCP server.",
    code: "gemini mcp add --transport http pubbug https://pubbug.org/api/mcp",
    copyLabel: "Copy command",
  },
  {
    id: "opencode",
    label: "OpenCode",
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
] as const;

export function McpConnect() {
  const [activeId, setActiveId] = useState<(typeof CLIENTS)[number]["id"]>("claude");
  const current = CLIENTS.find((c) => c.id === activeId) || CLIENTS[0];

  return (
    <div>
      <div className="mcp-client-tabs" role="tablist" aria-label="MCP client">
        {CLIENTS.map((client) => (
          <button
            key={client.id}
            type="button"
            role="tab"
            aria-selected={client.id === activeId}
            className={client.id === activeId ? "active" : ""}
            onClick={() => setActiveId(client.id)}
          >
            {client.label}
          </button>
        ))}
      </div>
      <p>{current.note}</p>
      <pre>{current.code}</pre>
      <div className="actions">
        <Copy label={current.copyLabel} value={current.code} />
      </div>
    </div>
  );
}
