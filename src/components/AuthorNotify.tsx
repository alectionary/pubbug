"use client";

import { useState } from "react";
import { Mail } from "lucide-react";
import { stripEmbeddedProofMarkers } from "@/lib/domain/comment-format";
import { Copy } from "./CopyButton";
import s from "./AuthorNotify.module.css";

type ContactInfo = {
  doi: string;
  title: string;
  journal: string;
  authors: Array<{
    name: string;
    email?: string;
    orcid?: string;
    corresponding: boolean;
  }>;
};

export function AuthorNotify({
  doi,
  recordNumber,
  location,
  summary,
}: {
  doi: string;
  recordNumber: number;
  location: string;
  summary: string;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [info, setInfo] = useState<ContactInfo | null>(null);
  const [recipient, setRecipient] = useState("");

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !info && !loading) {
      setLoading(true);
      try {
        const res = await fetch(
          "/api/author-contact?doi=" + encodeURIComponent(doi),
        );
        if (res.ok) {
          const data = (await res.json()) as ContactInfo;
          setInfo(data);
          const firstEmail = data.authors.find((a) => a.email)?.email;
          if (firstEmail) setRecipient(firstEmail);
        }
      } catch {
      } finally {
        setLoading(false);
      }
    }
  }

  const recordUrl = `https://pubbug.org/records/${recordNumber}?author=1#compose-comment`;
  const paperTitle = info?.title || doi;
  const cleanSummary = stripEmbeddedProofMarkers(summary).replace(/\s+/g, " ").trim();
  const excerpt = cleanSummary.slice(0, 260);
  const subject = `Post-publication question on ${paperTitle.slice(0, 90)} (${doi})`;
  const body = [
    "Dear authors,",
    "",
    `A reader posted a public question or check on PubBug regarding "${paperTitle}" (DOI: ${doi})${location && location !== "Paper" ? `, specifically ${location}` : ""}.`,
    "",
    `Summary: "${excerpt}${cleanSummary.length > 260 ? "…" : ""}"`,
    "",
    `Read the record and post an author response directly here:`,
    recordUrl,
    "",
    "You can reply publicly as a self-declared author (and optionally confirm authorship via your ORCID profile) or share clarifying source data. No PubBug account email is required.",
  ].join("\n");

  const mailtoHref = `mailto:${encodeURIComponent(recipient.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return (
    <span className={s.wrap}>
      <button
        type="button"
        className={s.trigger}
        aria-expanded={open}
        onClick={() => void toggle()}
      >
        <Mail size={14} aria-hidden="true" /> Notify author
      </button>
      {open && (
        <div className={s.panel} role="region" aria-label="Notify corresponding author">
          <div className={s.head}>
            <strong>Invite an author response</strong>
            <button type="button" className={s.close} onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
          <p className={s.note}>
            Sends from your own email client — PubBug never sends unsolicited emails or stores author addresses.
          </p>
          {loading && <p className={s.loading}>Looking up corresponding author metadata…</p>}
          {info && info.authors.length > 0 && (
            <div className={s.chips}>
              {info.authors.map((a) => (
                <button
                  key={a.name + (a.email || "")}
                  type="button"
                  className={s.chip}
                  onClick={() => {
                    if (a.email) setRecipient(a.email);
                  }}
                  disabled={!a.email}
                >
                  {a.name}
                  {a.email ? ` · ${a.email}` : a.orcid ? ` · ORCID ${a.orcid}` : ""}
                </button>
              ))}
            </div>
          )}
          <label className={s.field}>
            <span>Recipient email (optional — or leave blank to fill in your mail app)</span>
            <input
              type="email"
              placeholder="corresponding.author@university.edu"
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
            />
          </label>
          <pre className={s.draft}>{`Subject: ${subject}\n\n${body}`}</pre>
          <div className={s.actions}>
            <a className="cta" href={mailtoHref}>
              <Mail size={14} aria-hidden="true" /> Open in email app
            </a>
            <Copy label="Copy notification text" value={`Subject: ${subject}\n\n${body}`} />
          </div>
        </div>
      )}
    </span>
  );
}
