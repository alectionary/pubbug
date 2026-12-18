import { base, protocol, replays } from "@/lib/domain/blacklight";

export function GET(){
  return Response.json({
    date:"2026-12-18", protocol, original:base, code:"https://pubbug.org/replay-blacklight.py",
    scope:"Three selected numerical replays using published parameters. No estimate of prevalence, cause or intent.",
    checks:replays.map(r=>({...r,recipe:base+"recipes/"+r.id+"/",shiftedMatches:0}))
  });
}
