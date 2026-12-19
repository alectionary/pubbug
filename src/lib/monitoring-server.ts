import { buildMonitoring, type MonitorLog } from "./domain/monitoring";
import { literatureIndex } from "./domain/literature";
import { unifiedCases } from "./ledger";
import { community, store } from "./store";

export function visibleHistory(log:MonitorLog|null, cases:{caseId:string}[]) {
  const visible = new Set(cases.map(c=>c.caseId));
  return log ? {...log,events:log.events.filter(event=>visible.has(event.id))} : null;
}

export async function monitoringData(id="", catalogue=false, includePeers=false) {
  const snapshot = await community().catch(()=>null);
  const cases = unifiedCases(snapshot);
  const [scans,log] = await Promise.all([
    literatureIndex(cases,"monitoring"),
    catalogue ? null : store({op:"monitor_report",id}).then(async res=>res.ok ? await res.json() as MonitorLog : null).catch(()=>null),
  ]);
  const result = buildMonitoring(cases,snapshot,scans);
  return {...result,log:visibleHistory(log,cases),cases:id && !includePeers?result.cases.filter(c=>c.id===id):result.cases};
}
