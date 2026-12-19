import { notFound } from "next/navigation";
import { LockKeyhole, ArrowUpRight } from "lucide-react";
import { workbookRecheck } from "@/lib/domain/workbook-rechecks";
import { findUnifiedCase } from "@/lib/ledger";
import { readings, pilot } from "@/lib/domain/second-reading";
import { buildMetadata } from "@/lib/seo";
import { Copy } from "@/components/Submit";
import { Worksheet } from "../Worksheet";
import s from "../reading.module.css";

type Props = { params: Promise<{id:string}> };

export async function generateMetadata({params}: Props) {
  const {id} = await params;
  const item = readings.find(r => r.id === id);
  if (!item) return {};
  return buildMetadata({
    title: item.question,
    description: "Read " + item.place + " in the original paper. Write a private note before comparing interpretations.",
    path: item.path,
  });
}

export default async function Page({params}: Props) {
  const {id} = await params;
  const item = readings.find(r => r.id === id);
  if (!item) notFound();
  const c = findUnifiedCase(item.id);
  const workbook = c && workbookRecheck(c);
  return <div className={s.page}>
    <div className={s.line}>
      <a href="/second-reading">← Choose a different question</a>
      <span className={s.lock}><LockKeyhole size={15}/> Private until you share</span>
    </div>
    <h1>{item.question}</h1>
    <section className={s.source}>
      <span className={s.kicker}>{item.journal} · {item.year}</span>
      <h2>{item.paper}</h2>
      <p><strong>Find {item.place}</strong></p>
      <div className="actions">
        <a className="cta" href={item.source} rel="noreferrer" target="_blank">Open the paper <ArrowUpRight size={16}/></a>
        {workbook && <a href={workbook.url} rel="noreferrer" target="_blank">Download original workbook</a>}
        <a href={"https://doi.org/"+item.doi} target="_blank" rel="noreferrer">{item.doi}</a>
      </div>
    </section>
    <Worksheet key={item.id + item.revision} item={item}/>
    <details className={s.details}>
      <summary>Reading with colleagues?</summary>
      <p>Use a separate device or tab for each reader. Compare only after everyone has written their own assessment. A group discussion is one contribution.</p>
      <div className="actions">
        <Copy label="Copy invitation" value={`Could you take a fresh look at ${item.place} in this paper? ${item.question} Start with the source and compare notes afterwards. Disagreement and uncertainty are both useful. You can keep your notes private. https://pubbug.org${item.path}`}/>
        <Copy label="Copy question link" value={"https://pubbug.org"+item.path}/>
        {item.id === pilot && <a href="/journal-club/first-reading.pdf" download>Blank worksheet (PDF)</a>}
        <a href="/journal-club">Host instructions</a>
      </div>
    </details>
    <div className={s.foot}>Bunsen and PubBug share editorial control. <a href="/accountability">Who checks PubBug?</a></div>
  </div>;
}
