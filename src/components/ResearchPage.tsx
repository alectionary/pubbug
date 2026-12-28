import type { researchTools } from "@/lib/research-tools";
import { ResearchTool } from "./ResearchTool";
import { JsonLd } from "./JsonLd";
import { webApplicationJsonLd, breadcrumbJsonLd } from "@/lib/seo";
import { STATIC_CASES } from "@/lib/ledger";
import { traceFor } from "@/lib/trace-index";
import { PrivacyBadge } from "./SurfaceChrome";
import s from "./Calculator.module.css";

export function ResearchPage({tool:t}:{tool:typeof researchTools[number]}) {
  const path="/tools/"+t.slug;
  const cases=t.slug==="duplicate-spectrum-checker" ? STATIC_CASES.filter(c=>traceFor(c) && /xps|raman/i.test(c.slug)) : [];
  return <div className={s.page}>
    <JsonLd data={[webApplicationJsonLd({name:t.title,description:t.description,path}),breadcrumbJsonLd([{name:"PubBug",path:"/"},{name:"Tools",path:"/tools"},{name:t.title,path}])]}/>
    <a className={s.backLink} href="/tools#specific-checks-heading">← All tools</a>
    <div className={s.eyebrow}>
      <PrivacyBadge boundary="local-browser" />
    </div>
    <h1 className={s.title}>{t.title}</h1>
    <p className={s.lead}>{t.description}</p>
    <p className={s.helper}>{t.input}</p>
    <ResearchTool slug={t.slug} example={t.example}/>
    <div className={s.infoGrid}>
      <section className={s.infoCard}><h2>How to read the example</h2><p>{t.method}</p></section>
      <section className={s.infoCard}><h2>Before reporting a discrepancy</h2><p>{t.limits}</p></section>
    </div>
    <a className={s.caseLink} href={t.related}>{t.next} →</a>
    {!!cases.length && <><h2 className={s.sectionHeading}>Try published source data</h2><div className={s.caseCard}>{cases.map(c=><a key={c.caseId} className={s.caseLink} href={c.canonicalPath+"#replay"}>{c.title}</a>)}</div></>}
  </div>;
}
