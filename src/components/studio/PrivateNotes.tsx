"use client";
import { useEffect, useState } from "react";
import { PROVIDER_NAMES } from "@/lib/studio-constants";
import type { Review } from "@/lib/studio";

export const STUDIO_RETURN_STORAGE_KEY = "pubbug-studio-return:";

type Note = Pick<Review, "imported" | "provider" | "mode" | "summary" | "evidence" | "limitations">;

export function PrivateNotes({ taskKey }: { taskKey: string }) {
  const [notes, setNotes] = useState<Note[]>([]);
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = sessionStorage.getItem(STUDIO_RETURN_STORAGE_KEY + taskKey);
        if (saved) setNotes(JSON.parse(saved));
      } catch {}
    }, 0);
    return () => clearTimeout(timer);
  }, [taskKey]);
  if (!notes.length) return null;
  return (
    <aside className="check-call studio-check">
      <strong>Private Studio notes · {notes.length}</strong>
      <p>Compare these notes against the source, write your own conclusion below, and list any agents used. Notes stay in this tab.</p>
      <div className="check-notes">
        {notes.map((n) => <article key={`${n.provider}|${n.mode}|${n.summary}|${n.evidence}|${n.limitations}`}>
          <small>{n.imported ? "Imported result" : PROVIDER_NAMES[n.provider]} · {n.mode}</small>
          <p><strong>{n.summary}</strong></p>
          <p>{n.evidence || "No evidence supplied."}</p>
          <p><b>Limits</b> · {n.limitations || "None stated"}</p>
        </article>)}
      </div>
      <button className="run" onClick={() => {
        sessionStorage.removeItem(STUDIO_RETURN_STORAGE_KEY + taskKey);
        setNotes([]);
      }}>Clear notes from this form</button>
    </aside>
  );
}
