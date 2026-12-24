import { ArrowUpRight, CircleCheck, Clock3, UsersRound } from "lucide-react";
import s from "./ReviewStatus.module.css";

type Counts = {editorialCount: number; submissionCount: number; pendingCount: number};

export function ReviewStatus({data, active}: {data: Counts; active?: "review" | "assessments"}) {
  const waiting = data.submissionCount - data.editorialCount;
  const Icon = waiting ? Clock3 : CircleCheck;
  return <div role="navigation" className={s.status} aria-label="Review progress">
    <a href="/assessments" aria-current={active === "assessments" ? "page" : undefined}>
      <Icon size={20} color={waiting ? "var(--amber)" : "var(--ok)"} aria-hidden />
      <span><b>PubBug checks</b><small>{waiting ? waiting + " waiting" : "Checks complete"} · AI-assisted</small></span>
      <strong>{data.editorialCount}<small> / {data.submissionCount}</small></strong>
      {!active || active === "review" ? <ArrowUpRight size={16} aria-hidden /> : null}
    </a>
    <a href="/review" aria-current={active === "review" ? "page" : undefined}>
      <UsersRound size={20} color="var(--green)" aria-hidden />
      <span><b>Awaiting human review</b><small>Reports open for votes</small></span>
      <strong>{data.pendingCount}</strong>
      {active !== "review" && <ArrowUpRight size={16} aria-hidden />}
    </a>
  </div>;
}
