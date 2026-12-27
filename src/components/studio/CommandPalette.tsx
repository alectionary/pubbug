"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Command, Search } from "lucide-react";
import polish from "./StudioPolish.module.css";

export type StudioCommand = {
  id: string;
  group: string;
  label: string;
  hint?: string;
};

export function CommandPalette({
  open,
  commands,
  onRun,
  onClose,
}: {
  open: boolean;
  commands: StudioCommand[];
  onRun: (id: string) => void;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <CommandPaletteDialog
      commands={commands}
      onRun={onRun}
      onClose={onClose}
    />
  );
}

function CommandPaletteDialog({
  commands,
  onRun,
  onClose,
}: {
  commands: StudioCommand[];
  onRun: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const current = dialog.current;
    current?.showModal();
    inputRef.current?.focus();
    return () => current?.close();
  }, []);

  useEffect(() => {
    const current = dialog.current?.querySelectorAll(".studio-cmd-list button")[cursor];
    current?.scrollIntoView({block:"nearest"});
  }, [cursor]);

  const allFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q) ||
        (c.hint || "").toLowerCase().includes(q),
    );
  }, [commands, query]);
  const filtered = allFiltered.slice(0, 30);

  return (
    <dialog
      className={`studio-cmd-box ${polish.cmdBox}`} ref={dialog} aria-label="Studio command palette"
      onCancel={onClose}
      onPointerDown={event => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
      }}
    >
        <div className="studio-cmd-input">
          <Search size={15} />
          <input
            ref={inputRef}
            role="combobox"
            aria-label="Search commands"
            aria-expanded="true"
            aria-controls="studio-commands"
            aria-activedescendant={filtered[cursor] ? "command-" + cursor : undefined}
            aria-autocomplete="list"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              const results = dialog.current?.querySelector(".studio-cmd-list");
              if (results) results.scrollTop = 0;
              setCursor(0);
            }}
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
                onRun(filtered[cursor].id);
                onClose();
              }
            }}
            placeholder="Search papers, review types and commands"
          />
          <kbd>ESC</kbd>
        </div>
        <div className="studio-cmd-list" id="studio-commands" role="listbox" aria-label="Commands">
          {filtered.length === 0 ? (
            <small role="option" aria-selected={false} aria-disabled="true" className="studio-cmd-empty">No matching commands</small>
          ) : (
            filtered.map((cmd, idx) => (
              <button
                key={cmd.id}
                role="option"
                tabIndex={-1}
                id={"command-"+idx}
                aria-selected={idx === cursor}
                type="button"
                className={idx === cursor ? "active" : ""}
                onMouseEnter={() => setCursor(idx)}
                onClick={() => {
                  onRun(cmd.id);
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
        {allFiltered.length > filtered.length && (
          <small className="studio-cmd-empty">
            Showing {filtered.length} of {allFiltered.length} commands · type to filter
          </small>
        )}
    </dialog>
  );
}

export function CommandTrigger({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="chip-btn"
      onClick={event => {
        event.currentTarget.focus({preventScroll:true});
        onClick();
      }}
      aria-label="Open commands"
      aria-keyshortcuts="Meta+k Control+k"
      title="Open command palette (⌘K / Ctrl+K)"
    >
      <Command size={12} aria-hidden="true" />
      <span>K</span>
    </button>
  );
}
