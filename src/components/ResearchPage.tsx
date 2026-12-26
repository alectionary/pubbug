import type { researchTools } from "@/lib/research-tools";
import { ResearchTool } from "./ResearchTool";
import { JsonLd } from "./JsonLd";
import { webApplicationJsonLd, breadcrumbJsonLd } from "@/lib/seo";
import { STATIC_CASES } from "@/lib/ledger";
import { traceFor } from "@/lib/trace-index";

export function ResearchPage({tool:t}:{tool:typeof researchTools[number]}) {
  const path="/tools/"+t.slug;
  const cases=t.slug==="duplicate-spectrum-checker" ? STATIC_CASES.filter(c=>traceFor(c) && /xps|raman/i.test(c.slug)) : [];
  return <div className="narrow tool-page">
    <JsonLd data={[webApplicationJsonLd({name:t.title,description:t.description,path}),breadcrumbJsonLd([{name:"PubBug",path:"/"},{name:"Tools",path:"/tools"},{name:t.title,path}])]}/>
    <a className="back-link" href="/tools#specific-checks-heading">← All tools</a>
    <h1>{t.title}</h1>
    <p className="page-lead">{t.description}</p>
    <p>{t.input}</p>
    <p className="tool-privacy">Your input stays in this browser.</p>
    <ResearchTool slug={t.slug} example={t.example}/>
    <h2>How to read the example</h2><p>{t.method}</p>
    <h2>Before reporting a discrepancy</h2><p>{t.limits}</p>
    <a href={t.related}>{t.next} →</a>
    {!!cases.length && <><h2>Try published source data</h2>{cases.map(c=><p key={c.caseId}><a href={c.canonicalPath+"#replay"}>{c.title}</a></p>)}</>}
  </div>;
}
