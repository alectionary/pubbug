"use client";
import dynamic from "next/dynamic";
import { useState } from "react";
import { count } from "@/lib/participation";
import { Invite } from "./Invite";
import type { Finding } from "./Findings";
import s from "./Investigation.module.css";

export { Follow, Following } from "./Following";

const InvestigationPicker = dynamic(
  () => import("./InvestigationPicker").then((m) => m.InvestigationPicker),
  { loading: () => <p role="status">Loading investigations…</p> },
);

export function ShareFinding({ item }: { item: Pick<Finding, "path" | "title" | "slug" | "invitation"> }) {
  return (
    <div className={s.links}>
      <Invite question={item.invitation || item.title} url={"https://pubbug.org" + item.path} />
      <a href={"/api/og/" + encodeURIComponent(item.slug)} download={item.slug + ".png"}>
        Download share image
      </a>
    </div>
  );
}

export function Investigation({
  items,
  live,
  loadFindings,
  findingsLoading,
}: {
  items: Finding[];
  live: boolean;
  loadFindings?: (() => Promise<Finding[]>) | undefined;
  findingsLoading?: boolean | undefined;
}) {
  const [mode, choose] = useState("");
  function start(next: string) {
    void loadFindings?.();
    choose(next);
    count("match");
  }
  return (
    <div className={s.start}>
      <div className={s.actions}>
        <button
          className="cta"
          aria-expanded={!!mode}
          onMouseEnter={() => {
            void loadFindings?.();
          }}
          onFocus={() => {
            void loadFindings?.();
          }}
          onClick={() => (mode ? choose("") : start("quick"))}
        >
          {mode ? "Close investigation" : "Investigate another result"}
        </button>
      </div>
      {mode && (
        <InvestigationPicker
          items={items}
          live={live}
          mode={mode}
          start={start}
          loading={findingsLoading}
        />
      )}
    </div>
  );
}
