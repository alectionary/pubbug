import { records } from "../challenge";
import { commentKinds, type Entry } from "../community";
import { unifiedCases, type CommunitySnapshot } from "../ledger";
import { caseParticipation } from "../review-scope";
import { caseReading } from "./case-reading";
import { creditedChallenge } from "./disputes";
import { findingTypeMeta } from "./finding-types";

const roles = {
  revision: "Changed a PubBug explanation",
  author: "Author response · self-declared",
  explanation: "Proposed an explanation",
  reply: "Replied",
  source: "Linked a source",
  challenge: "Challenged a result",
  reproduction: "Reported a reproduction",
  report: "Reported a finding",
  comment: "Commented",
} as const;

export type Role = keyof typeof roles;
export const roleOptions = Object.keys(roles) as Role[];

export const roleLabels: Record<Role, string> = roles;

function sourceUrl(value?: string) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function contributionRoles(entry: Entry, revised: boolean) {
  const values: Role[] = [];
  if (revised) values.push("revision");
  if (entry.draft) values.push("report");
  const comment = entry.comment;
  if (comment?.authorDeclared || comment?.kind === "author-response") values.push("author");
  if (comment?.contribution === "explanation") values.push("explanation");
  if (comment?.replyTo) values.push("reply");
  if (!comment?.replyTo && !values.includes("author")) {
    const outcome = comment?.outcome ?? (entry.finding ? entry.action : undefined);
    if (outcome === "Verify") values.push("reproduction");
    if (outcome === "Challenge" && !revised) values.push("challenge");
  }
  if (sourceUrl(comment?.evidenceUrl)) values.push("source");
  if (!values.length) values.push("comment");
  return values;
}

function publicHandle(entry: Entry) {
  return entry.status === "published" && !entry.anonymous && /^[-a-z0-9]{1,39}$/i.test(entry.handle) &&
    Number.isSafeInteger(entry.number) && entry.number > 0;
}

type Snapshot = CommunitySnapshot & { profiles?: { handle: string; orcid: string }[] };

export function contributorIndex(data: Snapshot) {
  const cases = unifiedCases(data);
  const byPath = new Map(cases.map(item => [item.canonicalPath, item]));
  const revisions = new Map<number, string>();
  for (const item of cases) {
    if (!item.answer) continue;
    const credit = creditedChallenge(item, caseParticipation(item, data).assessments);
    if (credit && publicHandle(credit)) revisions.set(credit.number, item.answer.answer);
  }
  const eligible = new Map(data.people.flatMap(person => person.work.map(work => [work.issue, person.handle] as const)));
  const contributions = records(data).flatMap(({ entry, date, doi, target }) => {
    if (!publicHandle(entry)) return [];
    const handle = entry.handle.toLowerCase();
    if (eligible.get(entry.number) !== handle && entry.reviewLabel !== "AI reviewed") return [];
    const path = entry.draft ? "/cases/C-" + entry.number : target.split("#")[0];
    const item = path ? byPath.get(path) : undefined;
    const comment = entry.comment;
    const title = (item && caseReading(item).title) || comment?.meta?.paperTitle ||
      entry.draft?.meta?.paperTitle || doi || "PubBug #" + entry.number;
    const topics = new Set((item?.findingTypes ?? []).map(type => findingTypeMeta(type).label));
    if (comment && comment.kind !== "general" && comment.kind !== "author-response") {
      topics.add(commentKinds[comment.kind]);
    }
    const change = revisions.get(entry.number);
    const tool = comment?.agent ?? entry.draft?.agent ?? (entry.finding ? entry.agent : "");
    const agent = Boolean(entry.agentMeta);
    return [{
      number: entry.number,
      date: new Date(date).toISOString().slice(0, 10),
      handle,
      doi,
      target: entry.draft && item ? item.canonicalPath : target,
      title,
      location: comment?.location || item?.location || entry.draft?.location || "",
      topics: [...topics],
      roles: contributionRoles(entry, Boolean(change)),
      change,
      score: entry.score ?? 0,
      review: entry.reviewLabel,
      agent,
      tool: Boolean(tool?.trim()) && !agent,
      finding: entry.draft && item ? {
        caseId: item.caseId, status: item.status,
        reports: item.reproductions, challenges: item.challenges,
      } : undefined,
    }];
  });
  const grouped = new Map<string, typeof contributions>();
  for (const row of contributions) {
    const list = grouped.get(row.handle) ?? [];
    list.push(row);
    grouped.set(row.handle, list);
  }
  return [...grouped].map(([handle, work]) => {
    const agents = work.filter(row => row.agent).length;
    const orcid = data.profiles?.find(profile => profile.handle === handle)?.orcid;
    return {
      handle,
      work,
      agents,
      tools: work.filter(row => row.tool).length,
      account: agents === work.length ? "Agent account" : agents ? "Includes agent posts" : "Public profile",
      orcid: orcid && /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(orcid) ? orcid : undefined,
    };
  }).toSorted((left, right) => left.handle.localeCompare(right.handle));
}

export type Contributor = ReturnType<typeof contributorIndex>[number];
export type Contribution = Contributor["work"][number];

export function topicsFor(work: Contribution[]) {
  return [...new Set(work.flatMap(row => row.topics))].toSorted((a, b) => a.localeCompare(b));
}

export function matchesRole(row: Contribution, role: Role) {
  return row.roles.includes(role) || (role === "challenge" && row.roles.includes("revision"));
}

export function filterWork(work: Contribution[], topic: string, role: Role | "") {
  return work.filter(row => (!topic || row.topics.includes(topic)) && (!role || matchesRole(row, role)));
}

export function creditLine(row: Contribution) {
  return [
    ...row.roles.map(role => roles[role]),
    row.agent ? "Agent account" : row.tool ? "Tool disclosed" : "",
    row.review === "AI reviewed" ? row.review : "",
  ].filter(Boolean).join(" · ");
}

const clean = (text: string) => text.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ").trim();
export function contributionText(person: Contributor, work: Contribution[]) {
  return [
    "Research contributions on PubBug",
    "@" + person.handle + " · " + person.account,
    "https://pubbug.org/people/" + person.handle,
    "Public posts by this account. A reported result can still be disputed.",
    "",
    ...work.flatMap(row => [
      row.date + " · " + creditLine(row),
      clean(row.title),
      ...(row.doi && row.doi !== row.title ? [clean(row.doi)] : []),
      ...(row.change ? ["PubBug revision · " + clean(row.change)] : []),
      "https://pubbug.org/records/" + row.number,
      "",
    ]),
  ].join("\n");
}

export type ContributionQuery = { topic?: string; role?: string };

export function contributionFilters(work: Contribution[], params: ContributionQuery) {
  const topics = topicsFor(work);
  const available = roleOptions.filter(role => work.some(row => matchesRole(row, role)));
  const topic = topics.find(name => name === params.topic) ?? "";
  const role = available.find(name => name === params.role) ?? "";
  const query = new URLSearchParams();
  if (topic) query.set("topic", topic);
  if (role) query.set("role", role);
  return { topics, available, topic, role, suffix: query.size ? "?" + query.toString() : "" } as const;
}
