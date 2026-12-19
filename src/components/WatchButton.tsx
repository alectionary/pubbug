"use client";
import { useEffect, useState } from "react";
import { Bookmark, BookmarkCheck } from "lucide-react";
import { api } from "./Account";
import { normalizeIdentifier } from "@/lib/proof";

import { readWatches, samePaper, storeWatches, watchKey } from "@/lib/watchlist";

export function WatchButton({ doi, title }: { doi: string; title: string }) {
  const norm = normalizeIdentifier(doi);
  const [handle, setHandle] = useState<string | null>(null);
  const [local,setLocal] = useState(false);
  const [account,setAccount] = useState(false);
  const [loaded,setLoaded] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const watched = account || local;

  useEffect(() => {
    let cancelled = false;
    const sync = () => setLocal(readWatches().some(x=>samePaper(x.doi,norm)));
    sync();
    window.addEventListener("storage",sync);
    window.addEventListener(watchKey,sync);
    async function load() {
      try {
        const res = await api();
        if (cancelled) return;
        setHandle(res.handle || null);
        setAccount(Boolean(res.handle && res.watchlist?.some((x:{doi:string})=>samePaper(x.doi,norm))));
      } catch {
        if (cancelled) return;
        setHandle(null);
        setAccount(false);
        setNote("Account unavailable. Changes apply to this browser only.");
      } finally {
        if (!cancelled) setLoaded(norm);
      }
    }
    void load();
    return () => {
      cancelled = true;
      window.removeEventListener("storage",sync);
      window.removeEventListener(watchKey,sync);
    };
  }, [norm]);

  async function toggle() {
    setBusy(true);
    setNote("");
    try {
      if (handle && (account || !local)) {
        await api({
          op: watched ? "unwatch" : "watch",
          as: handle,
          doi: norm,
          title,
        });
        setAccount(!account);
        setNote(watched ? local ? "Removed from account. Still watched in this browser." : "Removed from watchlist." : "Saved to your account watchlist.");
      } else {
        const list = readWatches();
        const next = watched
          ? list.filter((x) => x.doi.toLowerCase() !== norm.toLowerCase())
          : [{ doi: norm, title, created: Date.now() }, ...list];
        storeWatches(next);
        setNote(
          watched
            ? "Removed from this browser's watchlist."
            : "Saved in this browser. See updates in My papers.",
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
        disabled={busy || loaded !== norm}
        aria-pressed={watched}
        onClick={toggle}
      >
        {watched ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}
        {account ? "Watching on account" : local ? "Watching in browser" : "Watch paper"}
      </button>
      {watched && <a href="/me">My papers</a>}
      {note && <small role="status" className="inline-note">{note}</small>}
    </span>
  );
}
