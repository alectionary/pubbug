"use client";
import { useEffect, useState } from "react";
import { Bookmark, BookmarkCheck } from "lucide-react";
import { api } from "./Account";
import { normalizeIdentifier } from "@/lib/proof";

const LOCAL_WATCH_KEY = "pubbug_local_watchlist";

function readLocalWatchlist(): Array<{ doi: string; title: string; created: number }> {
  try {
    const raw = localStorage.getItem(LOCAL_WATCH_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function WatchButton({ doi, title }: { doi: string; title: string }) {
  const norm = normalizeIdentifier(doi);
  const [handle, setHandle] = useState<string | null>(null);
  const [watched, setWatched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    let cancelled = false;
    const localWatched = readLocalWatchlist().some(
      (x) => x.doi.toLowerCase() === norm.toLowerCase(),
    );
    void (async () => {
      try {
        const res = await api();
        if (cancelled) return;
        if (res.handle) {
          setHandle(res.handle);
          const list = Array.isArray(res.watchlist) ? res.watchlist : [];
          setWatched(
            list.some(
              (x: { doi: string }) => x.doi.toLowerCase() === norm.toLowerCase(),
            ),
          );
        } else if (localWatched) {
          setWatched(true);
        }
      } catch {
        if (!cancelled && localWatched) {
          setWatched(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [norm]);

  async function toggle() {
    setBusy(true);
    setNote("");
    try {
      if (handle) {
        await api({
          op: watched ? "unwatch" : "watch",
          as: handle,
          doi: norm,
          title,
        });
        setWatched(!watched);
        setNote(watched ? "Removed from watchlist." : "Saved to your account watchlist.");
      } else {
        const list = readLocalWatchlist();
        const next = watched
          ? list.filter((x) => x.doi.toLowerCase() !== norm.toLowerCase())
          : [{ doi: norm, title, created: Date.now() }, ...list].slice(0, 100);
        localStorage.setItem(LOCAL_WATCH_KEY, JSON.stringify(next));
        setWatched(!watched);
        setNote(
          watched
            ? "Removed from this browser's watchlist."
            : "Saved in this browser. Sign in to sync across devices.",
        );
      }
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="watch-wrap">
      <button
        type="button"
        className={watched ? "run watched" : "run"}
        disabled={busy}
        onClick={toggle}
      >
        {watched ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}
        {watched ? "Watching" : "Watch paper"}
      </button>
      {watched && <a href="/me">My papers</a>}
      {note && <small className="inline-note">{note}</small>}
    </span>
  );
}
