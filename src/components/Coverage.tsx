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
    <p>These {runs.length} Bunsen runs in December 2026 checked {total("checked","Figures")} figures and {total("checked","Files")} supplementary files. A paper can appear in several runs. Each flag is a lead to investigate. One paper can trigger several flags, including false alarms.</p>
    <table>
      <thead><tr><th>Material</th><th>Paper scans</th><th>Items checked</th><th>Flags</th></tr></thead>
      <tbody>{["Figures","Files"].map(kind=><tr key={kind}><th scope="row">{kind}</th><td>{total("papers",kind)}</td><td>{total("checked",kind)}</td><td>{total("flags",kind)}</td></tr>)}</tbody>
    </table>
    <p>The <a href="/cases">public case count</a> covers all sources, including reader reports. It includes open and disputed cases. <a href="/outcomes">Corrected cases</a> are a subset. Some corrections predate PubBug.</p>
    <a href="/scan-coverage.json">Download the scan totals by run</a>
  </details>;
}
