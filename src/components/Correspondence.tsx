import type { UnifiedCase } from "@/lib/ledger";

const labels: Record<string,string> = {
  "author-responded":"Lab or author response",
  "editor-engaged":"Journal reply",
  clarified:"Bunsen follow-up",
  sent:"Question sent",
  resolved:"Published change"
};

export function Correspondence({item}:{item:UnifiedCase}) {
  const record = item.correspondence;
  if (!record?.eventCount || item.origin !== "bunsen") return null;
  return <div>
    {labels[record.status] ?? "Correspondence"}{record.office && " · "+record.office}
    {record.lastEventDate && <> · Last update <time>{record.lastEventDate}</time></>}
    {" · "}<a href={"https://bunsen.science/audits/corrections/#"+item.publicSlug}>Read the question and history</a>
  </div>;
}
