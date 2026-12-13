import fs from "node:fs";
import path from "node:path";
import { PaperCVESchema, type PaperCVE } from "./schema";

const REGISTRY_DIR = path.join(process.cwd(), "data", "pcves");

export function getAllPaperCVEs(): PaperCVE[] {
  if (!fs.existsSync(REGISTRY_DIR)) {
    return [];
  }
  const files = fs
    .readdirSync(REGISTRY_DIR)
    .filter((f) => f.endsWith(".json"))
    .sort();
  const entries: PaperCVE[] = [];
  for (const file of files) {
    const raw = fs.readFileSync(path.join(REGISTRY_DIR, file), "utf-8");
    const parsed = PaperCVESchema.parse(JSON.parse(raw));
    entries.push(parsed);
  }
  return entries.sort((a, b) => {
    const dateDiff =
      new Date(b.discoveryMethod.discoveredAt).getTime() -
      new Date(a.discoveryMethod.discoveredAt).getTime();
    if (dateDiff !== 0) return dateDiff;
    return b.id.localeCompare(a.id);
  });
}

export function getPaperCVEById(id: string): PaperCVE | null {
  const normalized = id.toUpperCase();
  return getAllPaperCVEs().find((entry) => entry.id.toUpperCase() === normalized) ?? null;
}

export function getPaperCVEsByDoi(doi: string): PaperCVE[] {
  const clean = doi.trim().toLowerCase().replace(/^https?:\/\/doi\.org\//, "");
  return getAllPaperCVEs().filter((entry) => entry.doi.toLowerCase() === clean);
}

export interface ContributorStat {
  name: string;
  mode: "HUMAN" | "AI_ASSISTED" | "DETERMINISTIC_SCRIPT";
  pipeline: string;
  findings: number;
  confirmations: number;
  disputes: number;
  precisionPct: number;
  reproducedRuns: number;
}

export function getRegistrySummary() {
  const all = getAllPaperCVEs();
  const totalCitationsImpacted = all.reduce((sum, p) => sum + p.citationsAtDiscovery, 0);
  const totalReproducedRuns = all.reduce((sum, p) => sum + p.verifications.reproducedRuns, 0);
  const totalConfirmations = all.reduce((sum, p) => sum + p.verifications.confirmed, 0);
  const retractedCount = all.filter((p) => p.status === "RETRACTED").length;
  const criticalCount = all.filter((p) => p.severity === "CRITICAL").length;

  const byDiscoverer = new Map<string, ContributorStat>();
  for (const entry of all) {
    const key = entry.discoveryMethod.discoverer;
    const prev = byDiscoverer.get(key);
    const confirmed = entry.verifications.confirmed;
    const disputed = entry.verifications.disputed;
    if (!prev) {
      byDiscoverer.set(key, {
        name: key,
        mode: entry.discoveryMethod.mode,
        pipeline: entry.discoveryMethod.pipeline ?? "Manual Verification",
        findings: 1,
        confirmations: confirmed,
        disputes: disputed,
        precisionPct: confirmed + disputed > 0 ? Number(((confirmed / (confirmed + disputed)) * 100).toFixed(1)) : 100,
        reproducedRuns: entry.verifications.reproducedRuns,
      });
    } else {
      const nextConf = prev.confirmations + confirmed;
      const nextDisp = prev.disputes + disputed;
      prev.findings += 1;
      prev.confirmations = nextConf;
      prev.disputes = nextDisp;
      prev.reproducedRuns += entry.verifications.reproducedRuns;
      prev.precisionPct =
        nextConf + nextDisp > 0 ? Number(((nextConf / (nextConf + nextDisp)) * 100).toFixed(1)) : 100;
    }
  }

  const contributors = [...byDiscoverer.values()].sort(
    (a, b) => b.confirmations - a.confirmations
  );

  return {
    totalCVEs: all.length,
    totalCitationsImpacted,
    totalReproducedRuns,
    totalConfirmations,
    retractedCount,
    criticalCount,
    contributors,
  };
}
