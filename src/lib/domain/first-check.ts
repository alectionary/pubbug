import type { UnifiedCase } from "../ledger";
import { filmFor } from "./films";
import { impactTarget } from "./disputes";

export function patientQuestion(cases: UnifiedCase[]) {
  const c = cases.find(item => item.pbId === "PB-003" && item.origin !== "community");
  if (!c || c.claimRevisionHash !== "857c1c089af47674dde8409736070cf7a2949967b49000b6803bb30555cbe088" ||
    c.proof?.method !== "frequency" || c.proof.inputs[0] !== 52 || c.proof.reported !== "99.7" ||
    c.corrected || !["open","reproduced","disputed"].includes(c.status)) return null;
  return {
    film:filmFor(c), caseId:c.caseId, hash:c.claimRevisionHash, path:c.canonicalPath, source:c.source,
    location:c.location, question:c.question, target:impactTarget(c), disputed:c.status==="disputed"
  };
}
export type PatientQuestion = NonNullable<ReturnType<typeof patientQuestion>>;
