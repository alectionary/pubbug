import type { SourceArtifact, UnifiedCase } from "../ledger";
import { sourceLinks } from "./finding-context";
import { readingFor } from "./second-reading";
import { feature, workbook } from "../challenge";
import { first, workbook7 } from "../weekly";

export type ReadingSource = { label: string; href: string; hint: string };

export const rocketTables = [
  {
    label: "Guideline, Table 16",
    href: "https://www.heart.org/-/media/Files/Professional/Quality-Improvement/Get-With-the-Guidelines/Get-With-The-Guidelines-AFIB/AFib-Month/joglaretal20232023areportofaccahaaccphrsguidelineforthediagnosisandmanagementofatrialfibrillation.pdf#page=47",
    hint: "Find “Intracranial bleeding” in the ROCKET AF column. The table heading says “Percentage Per Year”.",
  },
  {
    label: "ROCKET AF, Table 3",
    href: "https://www.stroke-manual.com/wp-content/uploads/2022/02/ROCKET-AF.pdf#page=8",
    hint: "Find “Intracranial hemorrhage” on page 890. Compare the Events and Event Rate columns for each drug.",
  },
] as const;

export function currentRocket(c: UnifiedCase) {
  return (
    c.caseId === "BSN-P-EE25C8D0" &&
    c.claimRevisionHash === "e3a6cd2999061dcebc7c4b470d353989713bb6c0c8337782a4ed63e4a10523ec" &&
    !c.impactWithdrawn &&
    !["overturned", "withdrawn", "retracted"].includes(c.baseStatus) &&
    c.sourceStatus !== "retracted"
  );
}

export function readingSources(c: UnifiedCase): readonly [ReadingSource, ...ReadingSource[]] {
  if (currentRocket(c)) return rocketTables;
  const task = readingFor(c);
  const links = sourceLinks(c);
  const paper = { label: "Open the paper", href: task.source, hint: c.location || task.place };
  const extra: ReadingSource[] = [];
  if (task.companion) {
    const [label, href] = task.companion;
    extra.push({ label, href, hint: task.place });
    paper.hint = c.paperTitle;
  }
  if (links.update) extra.push({ ...links.update, hint: "" });
  if (c.slug === feature || c.slug === first) {
    const file =
      c.slug === feature
        ? { label: "Figure 1G workbook", href: workbook }
        : { label: "Figure 7A workbook", href: workbook7 };
    return [{ ...file, hint: paper.hint }, { ...paper, hint: c.paperTitle }, ...extra];
  }
  return [paper, ...extra];
}

function webAddress(text: string | null) {
  if (!text || !/^https?:\/\//i.test(text) || !URL.canParse(text)) return null;
  return new URL(text);
}

export function sourceFile(file: SourceArtifact, sources: readonly ReadingSource[]) {
  const url = webAddress(file.url) ?? webAddress(file.name);
  const href = url?.href;
  const known = sources.find((item) => item.href === href);
  const name = webAddress(file.name) ? null : file.name;
  const host = url?.hostname.replace(/^www\./, "");
  const filename = url?.pathname.split("/").at(-1);
  const label =
    known?.label ||
    name ||
    (filename && /\.[a-z0-9]{2,5}$/i.test(filename) && filename.length <= 60 ? filename : host) ||
    "Publisher file";
  return { href, label, host: host === label ? undefined : host };
}

export function sourceLocations(c: UnifiedCase) {
  const pointers = c.proofStandard?.coordinates.items ?? [];
  const locations = pointers.map((point) => {
    const location = point.location.trim();
    const parts = [location];
    for (const [value, prefix] of [
      [point.tableRef, ""],
      [point.figurePanel, ""],
      [point.sheet, "Sheet "],
      [point.cellRange, "Cells "],
    ] as const) {
      if (value && !location.toLowerCase().includes(value.toLowerCase())) parts.push(prefix + value);
    }
    return parts.filter(Boolean).join(" · ");
  });
  return [...new Set(locations.filter((location) => location && location !== c.location))];
}
