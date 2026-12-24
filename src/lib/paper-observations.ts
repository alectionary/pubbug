import records from "../../data/paper-observations.json";

export type Observation = {
  location: string;
  anchor: string;
  page: number;
  text: string;
  calculation: string;
  reported: string;
  date: string;
  pdfHash: string;
};

export type ObservedPaper = {
  doi: string;
  pmid: string;
  pmcid: string;
  title: string;
  journal: string;
  year: number;
  notes: Observation[];
  update?: { doi: string; text: string };
};

export const observedPapers: ObservedPaper[] = records;

const index = new Map(observedPapers.flatMap(paper =>
  [paper.doi, paper.pmcid, "PMID:" + paper.pmid].map(key => [key.toLowerCase(), paper] as const)
));

export function observationsFor(id: string) {
  return index.get(id.toLowerCase());
}
