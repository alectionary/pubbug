"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { searchIdentifier } from "@/lib/domain/paper-id-search";
import { paperLink } from "@/lib/community-meta";
import s from "@/app/pubpeer-alternatives/alternatives.module.css";

type Props = {
  idPrefix: string;
  label?: string;
  placeholder?: string;
};

export function QuickPaperLookup({
  idPrefix,
  label = "Check any published paper on PubBug",
  placeholder = "Paste a DOI, PMID, arXiv ID, or paper title",
}: Props) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const inputId = `${idPrefix}-paper-lookup`;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const trimmed = value.trim();
    if (!trimmed) return;
    event.preventDefault();
    const id = searchIdentifier(trimmed);
    router.push(id ? paperLink(id) : "/?q=" + encodeURIComponent(trimmed.slice(0, 400)));
  }

  return (
    <div className={s.lookupBox}>
      <form
        className={s.lookupForm}
        action="/"
        method="get"
        role="search"
        aria-label={label}
        onSubmit={handleSubmit}
      >
        <label className={s.lookupLabel} htmlFor={inputId}>
          {label}
        </label>
        <div className={s.lookupRow}>
          <div className={s.lookupField}>
            <Search size={16} className={s.lookupIcon} aria-hidden="true" />
            <input
              id={inputId}
              name="q"
              type="search"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder={placeholder}
              maxLength={400}
              required
            />
          </div>
          <button type="submit" className="cta">
            Check paper
          </button>
        </div>
      </form>
      <div className={s.lookupFooter}>
        <span className={s.lookupExamplesLabel}>Examples:</span>
        <a className={s.lookupExample} href="/paper/10.1055%2Fa-2870-7457">
          10.1055/a-2870-7457 (PB-003)
        </a>
        <a className={s.lookupExample} href="/cases/feng-2024-lacu-xps-shift">
          Figure 1G spectra
        </a>
        <a className={s.lookupExample} href="/author-review">
          Check a private draft
        </a>
      </div>
    </div>
  );
}
