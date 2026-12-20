"use client";
import { useState } from "react";

export function CopyUrlButton({ value, label = "Copy" }: { value: string; label?: string | undefined }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  }

  return (
    <button type="button" className="run" onClick={() => void handleCopy()}>
      {copied ? "Copied" : label}
    </button>
  );
}
