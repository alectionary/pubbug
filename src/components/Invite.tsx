"use client";
import { count as track } from "@/lib/participation";
import { useState } from "react";
import { Share2 } from "lucide-react";

export function Invite({ question, url, label = "Invite a reviewer" }: { question: string; url: string; label?: string }) {
  const [status, set] = useState("");
  const tagged = new URL(url);
  tagged.searchParams.set("via", "invite");
  url = tagged.href;
  const text = "Can you check this independently? " + question;
  const message = text + "\n" + url;
  async function share() {
    try {
      if (navigator.share) {
        await navigator.share({ title: "PubBug", text, url });
        track("share");
        return;
      }
      await navigator.clipboard.writeText(message);
      set("Invite copied");
      track("share");
    } catch (e) {
      if ((e as Error).name !== "AbortError") set("Copy this invitation");
    }
  }
  return (
    <span className="watch-wrap">
      <button type="button" className="run" onClick={share}>
        <Share2 size={15} />
        {label}
      </button>
      {status && (
        <small className="inline-note" role="status">
          {status}
        </small>
      )}
      {status === "Copy this invitation" && (
        <textarea readOnly value={message} onFocus={(e) => e.target.select()} />
      )}
    </span>
  );
}
