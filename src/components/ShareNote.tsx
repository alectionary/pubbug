"use client";
import { useState } from "react";
import { Check, Copy, Mail } from "lucide-react";

type Props = {
  doi: string;
  location: string;
  question: string;
  details: string;
  url: string;
};

export function ShareNote({ doi, location, question, details, url }: Props) {
  const [copied, setCopied] = useState<"" | "pubpeer" | "email">("");

  const pubpeerText = [
    `Could the authors clarify a question regarding ${location}?`,
    "",
    question,
    "",
    details,
    "",
    `An independent, reproducible check is open for verification or correction (including alternative explanations and author responses) at ${url}`,
  ].join("\n");

  const authorEmailText = [
    `Subject: Clarification request regarding ${location} (${doi})`,
    "",
    "Dear Corresponding Author,",
    "",
    `While reading your paper (${doi}), we had a technical question about ${location}:`,
    "",
    question,
    "",
    details,
    "",
    "We are checking whether this reflects a different denominator, undisclosed baseline/reference, rounding, or a typographical error. If you have a brief clarification or correction note, we would be grateful to record it alongside the open calculation here:",
    url,
    "",
    "Best regards,",
  ].join("\n");

  async function copy(kind: "pubpeer" | "email", value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      setTimeout(() => setCopied(""), 2500);
    } catch {}
  }

  return (
    <>
      <button
        type="button"
        className="run"
        onClick={() => copy("pubpeer", pubpeerText)}
      >
        {copied === "pubpeer" ? <Check size={14} /> : <Copy size={14} />}
        {copied === "pubpeer" ? "PubPeer note copied" : "Copy PubPeer note"}
      </button>
      <button
        type="button"
        className="run"
        onClick={() => copy("email", authorEmailText)}
      >
        {copied === "email" ? <Check size={14} /> : <Mail size={14} />}
        {copied === "email" ? "Author email copied" : "Copy author email"}
      </button>
    </>
  );
}
