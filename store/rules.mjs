import replays from "../data/replays.json" with {type:"json"};
export const roles = ["Reproducer","Challenger","Editor"];
export const models = ["gpt-5.6-luna","gpt-5.6-terra","claude-sonnet-4-6"];
export const reasons = {
  supported: "Source values and calculation support this limited statement.",
  alternative: "Alternative explanations remain possible and the wording preserves them.",
  scoped: "The statement sticks to the cited data without inferring intent or cause.",
  source: "Identify the original table or cells, link the source and check for corrections.",
  calculation: "Show each input, operation, units and rounding so another reader can repeat the calculation.",
  context: "Explain the assumptions and test an alternative interpretation against the methods.",
  wording: "Remove identifying details and claims about intent. Describe only what the data show.",
  specialist: "A human needs to assess the image, interpretation, or consequences.",
};
export function identify(body) {
  const c = body.comment;
  if (!c || Object.keys(body).length !== 1 || c.kind !== "data" || c.outcome !== "Verify" || c.agent !== "") return null;
  const fields = ["doi", "location", "excerpt", "body", "evidenceUrl"];
  if (Object.hasOwn(c, "caseId") || Object.hasOwn(c, "claimRevisionHash")) {
    if (typeof c.caseId !== "string" || typeof c.claimRevisionHash !== "string") return null;
    fields.push("caseId", "claimRevisionHash");
  }
  if (Object.keys(c).length !== fields.length + 3) return null;
  return Object.keys(replays).find(key => fields.every(field => c[field] === replays[key][field])) || null;
}
export function decision(body, report, human) {
  const key = identify(body);
  const proof = key && replays[key];
  const reviews = report?.reviews;
  if (!Array.isArray(reviews) || reviews.length!==3 || !roles.every((role,i)=>{
    const r=reviews[i];
    return r?.role===role && models.includes(r.model) && ["support","revise","human"].includes(r.verdict) &&
      typeof r.reason==="string" && Object.hasOwn(reasons,r.reason) && (r.verdict==="support" ? r.reason===["supported","alternative","scoped"][i] : !["supported","alternative","scoped"].includes(r.reason));
  })) return null;
  const verified = proof && report.sha256===proof.sha256 && JSON.stringify(report.answers)===JSON.stringify(proof.answers);
  const publish = !human && verified && new Set(reviews.map(r=>r.model)).size>=2 && reviews.every(r=>r.verdict==="support");
  return {
    state:publish?"auto":"human",
    checked:Date.now(),
    reviews:reviews.map(({role,model,verdict,reason})=>({role,model,verdict,rationale:reasons[reason]})),
    ...(verified ? {sha256:proof.sha256,answers:proof.answers} : {}),
  };
}
