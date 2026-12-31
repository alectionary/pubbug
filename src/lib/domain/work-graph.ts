import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readFallbackDataText } from "../data-file";
import { getProcessSingleton } from "../process-cache";
import { normalizeIdentifier } from "../proof";

export type AuthorshipEdge = {
  researcherId: string;
  position: string;
  isCorresponding: boolean;
  institutionIds: string[];
};

export type AwardEdge = {
  funderId: string;
  awardId: string | null;
};

export type WorkUpdateEdge = {
  type: string;
  label: string;
  doi: string;
  date: string | null;
};

export type WorkNode = {
  doi: string;
  openAlexId: string | null;
  year: number | null;
  type: string | null;
  citedByCount: number | null;
  isRetracted: boolean;
  isOa: boolean;
  oaStatus: string | null;
  venueId: string | null;
  publisher: string | null;
  fieldId: string | null;
  subfieldId: string | null;
  topicId: string | null;
  authorships: AuthorshipEdge[];
  awards: AwardEdge[];
  updates: WorkUpdateEdge[];
};

export type ResearcherNode = {
  id: string;
  name: string;
  orcid: string | null;
};

export type InstitutionNode = {
  id: string;
  name: string;
  ror: string | null;
  countryCode: string | null;
  type: string | null;
};

export type FunderNode = {
  id: string;
  name: string;
  ror: string | null;
  crossrefId: string | null;
  countryCode: string | null;
  worksCount: number | null;
};

export type VenueNode = {
  id: string;
  name: string;
  issn: string | null;
  publisher: string | null;
  imprint?: string | null;
  worksCount: number | null;
  type: string | null;
};

export type FieldNode = {
  id: string;
  name: string;
  domain: string;
};

export type SubfieldNode = {
  id: string;
  name: string;
  fieldId: string | null;
};

export type TopicNode = {
  id: string;
  name: string;
  subfieldId: string | null;
  fieldId: string | null;
};

export type WorkGraph = {
  schema: string;
  generatedAt: string;
  sources: string[];
  stats: {
    requestedDois: number;
    enrichedWorks: number;
    researchers: number;
    institutions: number;
    funders: number;
    venues: number;
    fields: number;
    topics: number;
  };
  works: Record<string, WorkNode>;
  researchers: Record<string, ResearcherNode>;
  institutions: Record<string, InstitutionNode>;
  funders: Record<string, FunderNode>;
  venues: Record<string, VenueNode>;
  fields: Record<string, FieldNode>;
  subfields: Record<string, SubfieldNode>;
  topics: Record<string, TopicNode>;
};

export type ResolvedAuthorship = {
  researcher: ResearcherNode;
  position: string;
  isCorresponding: boolean;
  institutions: InstitutionNode[];
};

export type ResolvedAward = {
  funder: FunderNode;
  awardIds: string[];
};

export type WorkContext = {
  work: WorkNode;
  venue: VenueNode | null;
  publisher: string | null;
  field: FieldNode | null;
  subfield: SubfieldNode | null;
  topic: TopicNode | null;
  authorships: ResolvedAuthorship[];
  funders: ResolvedAward[];
  institutions: InstitutionNode[];
  countries: string[];
};

export function getWorkGraph(): WorkGraph {
  return getProcessSingleton("work-graph:data", () => {
    let raw: string;
    try {
      raw = readFileSync(join(process.cwd(), "data", "work-graph.json"), "utf8");
    } catch (error) {
      raw = readFallbackDataText("work-graph.json", error);
    }
    return JSON.parse(raw) as WorkGraph;
  });
}

export const WORK_GRAPH: WorkGraph = new Proxy({} as WorkGraph, {
  get(_target, prop) {
    const graph = getWorkGraph();
    const val: unknown = Reflect.get(graph, prop, graph);
    return typeof val === "function" ? val.bind(graph) : val;
  },
  has(_target, prop) {
    return Reflect.has(getWorkGraph(), prop);
  },
  ownKeys() {
    return Reflect.ownKeys(getWorkGraph());
  },
  getOwnPropertyDescriptor(_target, prop) {
    return Reflect.getOwnPropertyDescriptor(getWorkGraph(), prop);
  },
});

export function cleanGraphDoi(raw: string | null | undefined): string {
  if (!raw) return "";
  return normalizeIdentifier(raw).toLowerCase();
}

export function workNodeForDoi(
  doi: string | null | undefined,
  graph: WorkGraph = getWorkGraph(),
): WorkNode | null {
  const key = cleanGraphDoi(doi);
  if (!key) return null;
  return graph.works[key] ?? null;
}

export function workContextForDoi(
  doi: string | null | undefined,
  graph: WorkGraph = getWorkGraph(),
): WorkContext | null {
  const work = workNodeForDoi(doi, graph);
  if (!work) return null;
  const venue = work.venueId ? (graph.venues[work.venueId] ?? null) : null;
  const field = work.fieldId ? (graph.fields[work.fieldId] ?? null) : null;
  const subfield = work.subfieldId ? (graph.subfields[work.subfieldId] ?? null) : null;
  const topic = work.topicId ? (graph.topics[work.topicId] ?? null) : null;

  const instSeen = new Map<string, InstitutionNode>();
  const authorships: ResolvedAuthorship[] = [];
  for (const edge of work.authorships) {
    const researcher = graph.researchers[edge.researcherId];
    if (!researcher) continue;
    const institutions: InstitutionNode[] = [];
    for (const instId of edge.institutionIds) {
      const inst = graph.institutions[instId];
      if (!inst) continue;
      institutions.push(inst);
      instSeen.set(inst.id, inst);
    }
    authorships.push({
      researcher,
      position: edge.position,
      isCorresponding: edge.isCorresponding,
      institutions,
    });
  }

  const funderMap = new Map<string, ResolvedAward>();
  for (const award of work.awards) {
    const funder = graph.funders[award.funderId];
    if (!funder) continue;
    const cur = funderMap.get(funder.id) ?? { funder, awardIds: [] };
    if (award.awardId && !cur.awardIds.includes(award.awardId)) {
      cur.awardIds.push(award.awardId);
    }
    funderMap.set(funder.id, cur);
  }

  const institutions = [...instSeen.values()];
  const countries = [
    ...new Set(
      institutions
        .map((i) => i.countryCode)
        .filter((c): c is string => Boolean(c)),
    ),
  ].toSorted();

  return {
    work,
    venue,
    publisher: work.publisher || venue?.publisher || null,
    field,
    subfield,
    topic,
    authorships,
    funders: [...funderMap.values()],
    institutions,
    countries,
  };
}
