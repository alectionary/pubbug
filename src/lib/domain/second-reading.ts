import { campaigns } from "./campaigns";
import { STATIC_CASES, type UnifiedCase } from "../ledger";
import { caseReading } from "./case-reading";
import { impactTarget } from "./disputes";
import { sourceLinks } from "./finding-context";

export const pilot = "BSN-P-20055E30";
const registered = campaigns.find(c => c.id === "second-reading-2026-12");
if (!registered) throw Error("Missing registered second reading sample");
export const sample = registered;

const prompts: Record<string, [string, string, string]> = {
  [pilot]: ["Diagnostic accuracy", "Table 2 · EAT-10 cut-off of 3, OD row", "What does a negative swallowing screen mean for the people in this study?"],
  "BSN-P-B3394769": ["Clinical statistics", "Table 2 · Cardiovascular disease", "How would you report the odds ratio and its uncertainty for immediate orthostatic hypotension?"],
  "BSN-P-23B39DAC": ["Clinical statistics", "Methods and Table 4 · Symptom scores", "Which symptom scores and summaries does the trial’s rating scale allow?"],
  "BSN-P-70A89289": ["Clinical statistics", "Supplementary Table S37 · Page 79", "Which coronary events belong in each treatment group, and how are they counted?"],
  "PB-001": ["Exposure assessment", "Discussion · Reference dose for a 60 kg adult", "How does the estimated exposure compare with the reference dose?"],
  "BSN-P-11FA48FF": ["Microscopy", "Figure 6A · Panels 1 and 3", "What can the cell images tell us about the effect of reducing TrkA activity?"],
  "BSN-P-2E8CC414": ["Laboratory data", "Figure 5A · Growth measurements in the source workbook", "How were the individual growth measurements obtained and combined?"],
  "BSN-P-2ED8A993": ["Diffraction", "Figure 4d · 0 V and −0.1 V", "How do the diffraction profiles vary across the measured angles?"],
  "BSN-P-D3C7E382": ["Spectroscopy", "Supplementary Figure 29b · Positions 4 and 5", "Which features of the emission spectra vary with position?"],
  "BSN-P-C30F7EC6": ["Spectroscopy", "Figure 3B · Aqueous and organic chambers", "How does the figure distinguish the signals from the two chambers?"],
  "BSN-P-28E919BC": ["Spectroscopy", "Figure 3c · Infrared slices 4 and 7", "How do the infrared measurements compare after accounting for the plotting scale?"],
  "BSN-P-C516830B": ["Spectroscopy", "Figure 2c · Iron K-edge, two and three hours", "What evidence is there for a change in the iron environment over time?"],
  "BSN-P-1636163F": ["Spectroscopy", "Figure 2d and Supplementary Figure 2c", "What do the Raman measurements show at each excitation wavelength?"],
  "BSN-P-66AEEA2E": ["Diffraction", "Supplementary Figure 4 · Fresh and used catalyst", "What can the diffraction scans tell us about changes after catalyst use?"],
  "BSN-P-BB9F338E": ["Spectroscopy", "Figure 4c · Five and ten minutes", "Which features of the infrared spectra change over those five minutes?"],
  "BSN-P-419CB60C": ["Electrochemistry", "Figure 5a–d · Durability measurements", "What is the relationship between the reported voltage and resistance measurements?"],
  "BSN-P-27B95CBB": ["Diffraction", "Figure 5a · Before and after the first charge", "How would you describe the material’s diffraction pattern at each charge state?"],
  "BSN-P-9E7DFEF7": ["Diffraction", "Figure 1b · Source workbook, columns E–H", "What do the X-ray readings show after 30 hours and after 60 days in air?"],
};

export function readingFor(c: UnifiedCase) {
  const entry = sample.sample.find(s => s.caseId === c.caseId);
  const prompt = prompts[c.caseId];
  if (!entry || !prompt || entry.revision !== (c.claimRevisionHash ?? null) ||
    c.impactWithdrawn || ["withdrawn", "overturned", "retracted"].includes(c.baseStatus) ||
    c.sourceStatus === "retracted" || c.origin === "community") return null;
  const [field, place, question] = prompt;
  return {
    id: c.caseId,
    revision: entry.revision || "original",
    field, place, question,
    paper: c.paperTitle,
    doi: c.doi,
    journal: c.journal,
    year: c.year,
    source: c.caseId === pilot ? "https://pmc.ncbi.nlm.nih.gov/articles/PMC4282313/#tbl2" : sourceLinks(c).paper,
    path: "/second-reading/" + c.caseId,
    reviewed: sample.results.some(r => r.caseId === c.caseId && r.revision === entry.revision),
  };
}

export const readings = Object.keys(prompts).flatMap(id => {
  const c = STATIC_CASES.find(row => row.caseId === id);
  const reading = c && readingFor(c);
  return reading ? [reading] : [];
});

export type Reading = (typeof readings)[number];

export function comparison(id: string, revision: string) {
  const c = STATIC_CASES.find(row => row.caseId === id);
  if (!c || readingFor(c)?.revision !== revision) return null;
  const { title, lead } = caseReading(c);
  return {
    title, lead,
    revisionNote: c.revisionNote,
    target: impactTarget(c),
    path: c.canonicalPath,
    location: c.location,
    update: sourceLinks(c).update,
  };
}

export type Comparison = NonNullable<ReturnType<typeof comparison>>;
