import { useCallback, useEffect, useRef, useState } from "react";
import { HardDrive, Check } from "lucide-react";
import { z } from "zod";
import { restore, source, type Version } from "@/lib/author-review";
import s from "./review.module.css";

const key = "pubbug.private.review.1";
const snapshot = z.object({
  history: z.array(z.unknown()),
  index: z.number().int().min(-1),
  files: z
    .array(
      source.or(
        z.object({
          name: z.string(),
          text: z.literal(""),
          coverage: z.string(),
        }),
      ),
    )
    .min(1),
  journal: z.string(),
  focus: z.string(),
  study: z.object({
    question: z.string(),
    design: z.string(),
    result: z.string(),
    conclusion: z.string(),
    assumptions: z.string(),
  }),
  prepared: z.boolean(),
  cached: z.array(z.tuple([z.string(), z.string()])),
  saved: z.number(),
});
type Snapshot = Omit<z.infer<typeof snapshot>, "history" | "saved"> & {
  history: Version[];
};
export function recover(raw: string) {
  const data = snapshot.parse(JSON.parse(raw));
  const history = data.history.length
    ? restore(
        JSON.stringify({ format: "pubbug.author.v1", history: data.history }),
      )
    : [];
  if (data.index >= history.length) throw Error("Invalid draft");
  return { ...data, history };
}
export type RecoveryMode = "off" | "offer" | "saving" | "error" | "conflict";

export function Recovery({
  data,
  load,
  clearId,
  disabled,
  onModeChange,
  enableSignal = 0,
}: {
  data: Snapshot;
  load: (v: Snapshot) => void;
  clearId: number;
  disabled: boolean;
  onModeChange?: (mode: RecoveryMode) => void;
  enableSignal?: number;
}) {
  const [mode, change] = useState<RecoveryMode>("off");
  const stored = useRef<string | null>(null);
  const generation = useRef(clearId);
  const lastEnableSignal = useRef(enableSignal);

  useEffect(() => {
    onModeChange?.(mode);
  }, [mode, onModeChange]);

  const hasDraft = !!(data.history.length || data.files.some((f) => f.text));

  useEffect(() => {
    if (enableSignal === lastEnableSignal.current) return;
    lastEnableSignal.current = enableSignal;
    if (hasDraft) queueMicrotask(() => change("saving"));
  }, [enableSignal, hasDraft]);
  useEffect(() => {
    try {
      const previous = localStorage.getItem(key);
      stored.current = previous;
      if (previous) queueMicrotask(() => change("offer"));
    } catch {
      queueMicrotask(() => change("error"));
    }
    function sync(e: StorageEvent) {
      if (e.key !== key && e.key !== null) return;
      change((m) =>
        m === "saving" ? "conflict" : e.newValue ? "offer" : "off",
      );
      stored.current = e.newValue;
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const forget = useCallback(() => {
    try {
      if (localStorage.getItem(key) !== stored.current) {
        change("conflict");
        return;
      }
      localStorage.removeItem(key);
      stored.current = null;
      change("off");
    } catch {
      change("error");
    }
  }, []);
  useEffect(() => {
    if (generation.current !== clearId) {
      generation.current = clearId;
      if (mode === "saving") queueMicrotask(forget);
      return;
    }
    if (mode !== "saving") return;
    if (!hasDraft) {
      queueMicrotask(forget);
      return;
    }
    try {
      if (localStorage.getItem(key) !== stored.current) {
        queueMicrotask(() => change("conflict"));
        return;
      }
      const saved = Date.now();
      const value = JSON.stringify({ ...data, saved });
      localStorage.setItem(key, value);
      stored.current = value;
    } catch {
      queueMicrotask(() => change("error"));
    }
  }, [data, mode, clearId, hasDraft, forget]);
  if (mode === "error" || mode === "conflict")
    return (
      <p role="alert">
        {mode === "conflict"
          ? "Another tab changed the saved copy. Saving is paused here."
          : "Browser storage is unavailable or full. Changes may not be saved."}{" "}
        Download private history before closing.{" "}
        {mode === "error" && (
          <button className={s.textButton} onClick={forget}>
            Delete browser copy
          </button>
        )}
      </p>
    );
  if (mode === "offer")
    return (
      <div className={s.recovery}>
        <strong>A private review is saved in this browser</strong>
        <div className={s.actions}>
          <button
            disabled={disabled}
            onClick={() => {
              if (
                hasDraft &&
                !window.confirm("Replace your open work with the browser copy?")
              )
                return;
              try {
                const raw = localStorage.getItem(key);
                if (!raw || raw !== stored.current) {
                  change("conflict");
                  return;
                }
                load(recover(raw));
                change("saving");
              } catch {
                change("error");
              }
            }}
          >
            Resume on this device
          </button>
          <button
            className={s.textButton}
            disabled={disabled}
            onClick={() => {
              if (
                window.confirm(
                  "Delete the private review saved on this device?",
                )
              )
                forget();
            }}
          >
            Delete saved copy
          </button>
        </div>
        {hasDraft && (
          <small>
            The current work is separate and will not replace your saved review.
          </small>
        )}
      </div>
    );
  if (!hasDraft) return null;
  return (
    <div className={s.saveLine}>
      {mode === "saving" ? (
        <>
          <span>
            <Check size={15} /> Saved in this browser
          </span>
          <button
            disabled={disabled}
            className={s.textButton}
            onClick={() => {
              if (
                window.confirm(
                  "Turn off saving and remove the browser copy? Your work stays open.",
                )
              )
                forget();
            }}
          >
            Turn off and delete copy
          </button>
        </>
      ) : (
        <>
          <span>
            <HardDrive size={15} /> Save progress on this device
          </span>
          <button
            disabled={disabled}
            className={s.textButton}
            onClick={() => change("saving")}
          >
            Enable local autosave
          </button>
        </>
      )}
    </div>
  );
}
