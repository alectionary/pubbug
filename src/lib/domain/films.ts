import catalog from "../../../data/films.json";
import type { UnifiedCase } from "../ledger";

export type Film = { slug:string; revision:string; caption:string; aspect?:string };
const films: Record<string, Film> = catalog;

export function filmFor(c: UnifiedCase) {
  if (c.origin === "community" || c.corrected || !["open","reproduced"].includes(c.status)) return;
  const film = films[c.caseId];
  return film && film.revision === c.claimRevisionHash && film.slug === c.publicSlug ? film : undefined;
}
