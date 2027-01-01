import { notFound } from "next/navigation";
import { LockKeyhole, ArrowUpRight } from "lucide-react";
import { cache } from "react";
import { readingCase } from "@/lib/reading-case";
import { source } from "@/lib/community-meta";
import { readingFor, readingInvitation, pilot } from "@/lib/domain/second-reading";
import { workbookRecheck } from "@/lib/domain/workbook-rechecks";
import { JsonLd } from "@/components/JsonLd";
import { breadcrumbJsonLd, buildMetadata, truncateText } from "@/lib/seo";
import { Copy } from "@/components/CopyButton";
import { Worksheet } from "../Worksheet";
import s from "../reading.module.css";

type Props = { params: Promise<{id:string}> };

const loadCase = cache(readingCase);

export async function generateMetadata({params}: Props) {
  const {id} = await params;
  const c = await loadCase(id);
  if (!c) return {};
  const item = readingFor(c);
  return buildMetadata({
    title: truncateText(item.question, 58),
    description: "Read " + item.place + " in the original paper. Write a private note before comparing interpretations.",
    path: item.path,
    robots: { index: false, follow: true },
  });
}

export default async function Page({params}: Props) {
  const {id} = await params;
  const c = await loadCase(id);
  if (!c) notFound();
  const item = readingFor(c);
  const workbook = workbookRecheck(c);
  return <div className={s.page}>
    <JsonLd
      data={breadcrumbJsonLd([
        { name: "PubBug", path: "/" },
        { name: "Second reading", path: "/second-reading" },
        { name: truncateText(item.question, 60), path: item.path },
      ])}
    />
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
        {c.answer && <a href={c.answer.source.url} target="_blank" rel="noreferrer">{c.answer.source.name} ↗</a>}
        {item.companion && <a href={item.companion[1]} target="_blank" rel="noreferrer">{item.companion[0]} ↗</a>}
        <a href={source(item.doi)} target="_blank" rel="noreferrer">{item.doi}</a>
        {workbook && <a href={workbook.url} rel="noreferrer" target="_blank">Download original workbook</a>}
      </div>
    </section>
    <Worksheet key={item.id + item.revision} item={item}/>
    <details className={s.details}>
      <summary>Reading with colleagues?</summary>
      <p>Use one device or tab per reader. Compare only after everyone writes their assessment; a group discussion counts as one contribution.</p>
      <div className="actions">
        <Copy label="Copy invitation" value={readingInvitation(item)}/>
        <Copy label="Copy question link" value={"https://pubbug.org"+item.path}/>
        {item.id === pilot && item.inSample && <a href="/journal-club/first-reading.pdf" download>Blank worksheet (PDF)</a>}
        <a href="/journal-club">Host instructions</a>
      </div>
    </details>
    <div className={s.foot}>Bunsen and PubBug share editorial control. <a href="/accountability">Who checks PubBug?</a></div>
  </div>;
}
