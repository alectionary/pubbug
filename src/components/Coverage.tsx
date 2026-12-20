import runs from "../../public/scan-coverage.json";
import s from "./Discovery.module.css";

function total(field:"papers"|"checked"|"flags",kind?:string) {
  return runs.reduce((n,r)=>!kind || kind===r.kind ? n+r[field] : n,0).toLocaleString("en-US");
}

export function Coverage({published,corrected}:{published:number;corrected:number}) {
  return <details className={s.coverage}>
    <summary>
      <span><b>{total("papers")}</b> paper scans</span>
      <span><b>{total("flags")}</b> automated flags</span>
      <span><b>{published}</b> published cases</span>
      <span><b>{corrected}</b> corrected cases</span>
      <span>How we count</span>
    </summary>
    <p>In December 2026, Bunsen ran {runs.length} scans across {total("checked","Figures")} figures and {total("checked","Files")} supplementary files. A paper can appear in several scans and trigger several flags. Some flags are false alarms. The published cases also come from other sources. Dividing these totals cannot tell you how often papers contain errors or how often AI gets a flag right.</p>
    <table>
      <thead><tr><th scope="col">Material</th><th scope="col">Paper scans</th><th scope="col">Items checked</th><th scope="col">Flags</th></tr></thead>
      <tbody>{["Figures","Files"].map(kind=><tr key={kind}><th scope="row">{kind}</th><td>{total("papers",kind)}</td><td>{total("checked",kind)}</td><td>{total("flags",kind)}</td></tr>)}</tbody>
    </table>
    <p><a href="/cases">Published cases</a> include reader reports, open questions and <a href="/outcomes">corrections</a>. Some corrections predate PubBug.</p>
    <p><a href="/campaigns">Inspect campaigns and negative results</a> · <a href="/accountability">Review PubBug’s decisions</a></p>
    <a href="/scan-coverage.json">Download the scan totals by run</a>
  </details>;
}
