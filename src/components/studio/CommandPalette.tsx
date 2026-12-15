"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Command, Search } from "lucide-react";

export type StudioCommand = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  run: () => void;
};

export function CommandPalette({
  open,
  commands,
  onClose,
}: {
  open: boolean;
  commands: StudioCommand[];
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setCursor(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands.slice(0, 14);
    return commands
      .filter(
        (c) =>
          c.label.toLowerCase().includes(q) ||
          c.group.toLowerCase().includes(q) ||
          (c.hint || "").toLowerCase().includes(q),
      )
      .slice(0, 14);
  }, [commands, query]);

  useEffect(() => {
    setCursor(0);
  }, [query]);

  if (!open) return null;

  return (
    <div
      className="studio-cmd-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Studio command palette"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="studio-cmd-box">
        <div className="studio-cmd-input">
          <Search size={15} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setCursor((c) =>
                  filtered.length ? (c + 1) % filtered.length : 0,
                );
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setCursor((c) =>
                  filtered.length
                    ? (c - 1 + filtered.length) % filtered.length
                    : 0,
                );
              } else if (e.key === "Enter" && filtered[cursor]) {
                e.preventDefault();
                filtered[cursor].run();
                onClose();
              }
            }}
            placeholder="Jump to paper, run playbook, switch pane, export…"
          />
          <kbd>ESC</kbd>
        </div>
        <div className="studio-cmd-list">
          {filtered.length === 0 ? (
            <small className="studio-cmd-empty">No matching commands</small>
          ) : (
            filtered.map((cmd, idx) => (
              <button
                key={cmd.id}
                type="button"
                className={idx === cursor ? "active" : ""}
                onMouseEnter={() => setCursor(idx)}
                onClick={() => {
                  cmd.run();
                  onClose();
                }}
              >
                <span className="cmd-group">{cmd.group}</span>
                <span className="cmd-label">{cmd.label}</span>
                {cmd.hint && <small className="cmd-hint">{cmd.hint}</small>}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

export function CommandTrigger({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="chip-btn"
      onClick={onClick}
      title="Open command palette (⌘K / Ctrl+K)"
    >
      <Command size={13} />
      <span>⌘K</span>
    </button>
  );
}
