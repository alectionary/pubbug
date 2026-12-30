/**
 * In-process PubBug engine adapter implementing the 7-method dissertation
 * workspace contract directly against PubBug's TypeScript forensics modules
 * with zero child-process spawning.
 */
import { readFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import {
  auditDissertationByChapter,
  buildSourceInventory,
  validateAvailabilityLedger,
  validateDisagreementRecords,
  validateInventoryCoverage,
  type DissertationAuditReport,
  type DissertationAuditOptions,
  type SourceInventory,
} from "../forensics/dissertation-inventory";
import { auditLeanFiles, crossCheckLeanTheoremInventory } from "../forensics/lean-audit";
import { auditPdfHyperlinks } from "../forensics/pdf-links-audit";
import { runLocalDossierAudit } from "../local-dossier";
import { collectLeanAuditFiles, loadInputDocument } from "./document-loader";
import { computeEngineInfo, findPubBugRepoRoot } from "./engine-info";
import type { EngineInfo, PubBugEngineAdapter } from "./types";

export interface ResolvedPubBugInvocation {
  command: string;
  baseArgs: string[];
  resolvedPath: string;
  rootDir: string;
}

export function resolvePubBugInvocation(
  _configuredBin = "auto",
  { cwd = process.cwd() }: { cwd?: string } = {},
): ResolvedPubBugInvocation {
  const rootDir = findPubBugRepoRoot(cwd);
  const resolvedPath = join(rootDir, "bin", "pubbug.mjs");
  return {
    command: process.execPath,
    baseArgs: [resolvedPath],
    resolvedPath,
    rootDir,
  };
}

export class InProcessPubBugEngineAdapter implements PubBugEngineAdapter {
  readonly rootDir: string;
  private cachedEngineInfo: EngineInfo | null = null;

  constructor(options: { rootDir?: string; pubbugBin?: string } = {}) {
    this.rootDir = options.rootDir ? resolve(options.rootDir) : findPubBugRepoRoot();
  }

  async getEngineInfo(): Promise<EngineInfo> {
    if (this.cachedEngineInfo) return this.cachedEngineInfo;
    const info = await computeEngineInfo(this.rootDir);
    this.cachedEngineInfo = info;
    return info;
  }

  async dissertationInventory(filePath: string): Promise<SourceInventory> {
    const loaded = await loadInputDocument(filePath);
    return buildSourceInventory(loaded.input, {
      filename: loaded.filename,
      sourceSha256: loaded.sourceSha256,
    });
  }

  async dissertationAudit(
    filePath: string,
    options: { chapterIds?: string[]; planPath?: string } = {},
  ): Promise<{ exitCode: number; report: DissertationAuditReport }> {
    const loaded = await loadInputDocument(filePath);
    let coveragePlan: DissertationAuditOptions["coveragePlan"];
    if (options.planPath) {
      const rawPlan = await readFile(resolve(options.planPath), "utf8");
      coveragePlan = JSON.parse(rawPlan) as DissertationAuditOptions["coveragePlan"];
    }
    const chapterIds = Array.isArray(options.chapterIds)
      ? options.chapterIds.filter((c) => Boolean(c && c.trim()))
      : [];

    const report = await auditDissertationByChapter(loaded.input, {
      filename: loaded.filename,
      sourceSha256: loaded.sourceSha256,
      ...(coveragePlan ? { coveragePlan } : {}),
      ...(chapterIds.length > 0 ? { chapterIds } : {}),
    });

    if (
      chapterIds.length > 0 &&
      report.totals.chaptersAudited === 0 &&
      Array.isArray(report.unmatchedChapterIds) &&
      report.unmatchedChapterIds.length > 0
    ) {
      throw new Error(
        `No dissertation chapters matched requested filter: ${report.unmatchedChapterIds.join(", ")}`,
      );
    }

    const exitCode = report.coverageValidation && !report.coverageValidation.valid ? 2 : 0;
    return { exitCode, report };
  }

  async verifyPath(targetPath: string): Promise<{
    exitCode: number;
    report: Record<string, unknown>;
    stderr: string;
  }> {
    const { receipt } = await runLocalDossierAudit({
      targetPath: resolve(targetPath),
      privacyMode: "journal-ci",
    });
    return {
      exitCode: receipt.flagged > 0 ? 1 : 0,
      report: receipt as unknown as Record<string, unknown>,
      stderr: "",
    };
  }

  async validateCoverage(
    inventoryPath: string | null | undefined,
    options: {
      planPath?: string;
      disagreementsPath?: string;
      availabilityPath?: string;
      mode?: string;
    } = {},
  ): Promise<{ exitCode: number; validation: Record<string, unknown> }> {
    const mode =
      options.mode === "author_draft" || options.mode === "external_replication"
        ? options.mode
        : undefined;
    if (options.mode !== undefined && !mode) {
      throw new Error(
        `Invalid mode "${options.mode}". Expected "external_replication" or "author_draft".`,
      );
    }
    if (!options.planPath && !options.disagreementsPath && !options.availabilityPath) {
      throw new Error(
        "validateCoverage requires at least one of planPath, disagreementsPath, or availabilityPath.",
      );
    }
    if (options.planPath && !inventoryPath) {
      throw new Error("validateCoverage requires inventoryPath when planPath is provided.");
    }

    const rawInventory = inventoryPath
      ? (JSON.parse(await readFile(resolve(inventoryPath), "utf8")) as SourceInventory)
      : undefined;

    const coverageValidation = options.planPath
      ? validateInventoryCoverage(
          rawInventory as SourceInventory,
          JSON.parse(await readFile(resolve(options.planPath), "utf8")) as Parameters<
            typeof validateInventoryCoverage
          >[1],
        )
      : undefined;

    const disagreementsValidation = options.disagreementsPath
      ? validateDisagreementRecords(
          JSON.parse(await readFile(resolve(options.disagreementsPath), "utf8")) as Parameters<
            typeof validateDisagreementRecords
          >[0],
          rawInventory || mode
            ? { ...(rawInventory ? { inventory: rawInventory } : {}), ...(mode ? { mode } : {}) }
            : undefined,
        )
      : undefined;

    const availabilityValidation = options.availabilityPath
      ? validateAvailabilityLedger(
          JSON.parse(await readFile(resolve(options.availabilityPath), "utf8")) as Parameters<
            typeof validateAvailabilityLedger
          >[0],
        )
      : undefined;

    const allValid =
      (coverageValidation ? coverageValidation.valid : true) &&
      (disagreementsValidation ? disagreementsValidation.valid : true) &&
      (availabilityValidation ? availabilityValidation.valid : true);

    let payload: Record<string, unknown>;
    if (coverageValidation && !disagreementsValidation && !availabilityValidation) {
      payload = coverageValidation as unknown as Record<string, unknown>;
    } else if (coverageValidation) {
      payload = {
        ...(coverageValidation as unknown as Record<string, unknown>),
        valid: allValid,
        ...(disagreementsValidation ? { disagreementsValidation } : {}),
        ...(availabilityValidation ? { availabilityValidation } : {}),
      };
    } else {
      payload = {
        valid: allValid,
        ...(disagreementsValidation ? { disagreementsValidation } : {}),
        ...(availabilityValidation ? { availabilityValidation } : {}),
      };
    }

    return {
      exitCode: allValid ? 0 : 2,
      validation: payload,
    };
  }

  async leanAudit(
    leanDir: string,
    options: { inventoryPath?: string; theoremMapPath?: string; strict?: boolean } = {},
  ): Promise<{ exitCode: number; report: Record<string, unknown> }> {
    const files = await collectLeanAuditFiles(leanDir);
    const report = auditLeanFiles(files);

    let theoremCrossCheck: ReturnType<typeof crossCheckLeanTheoremInventory> | undefined;
    if (options.inventoryPath || options.theoremMapPath) {
      const invObj = options.inventoryPath
        ? (JSON.parse(await readFile(resolve(options.inventoryPath), "utf8")) as {
            statements?: Parameters<typeof crossCheckLeanTheoremInventory>[1];
          })
        : undefined;
      const statements = Array.isArray(invObj?.statements) ? invObj.statements : [];
      const theoremMap = options.theoremMapPath
        ? (JSON.parse(await readFile(resolve(options.theoremMapPath), "utf8")) as Parameters<
            typeof crossCheckLeanTheoremInventory
          >[2])
        : undefined;
      theoremCrossCheck = crossCheckLeanTheoremInventory(report, statements, theoremMap);
    }

    const payload = theoremCrossCheck
      ? { ...(report as unknown as Record<string, unknown>), theoremCrossCheck }
      : (report as unknown as Record<string, unknown>);

    let exitCode = 0;
    if (options.strict) {
      const hasSevere = report.summary.critical > 0 || report.summary.high > 0;
      const missingProofs = Boolean(theoremCrossCheck && !theoremCrossCheck.allMappedProved);
      if (hasSevere || missingProofs) exitCode = 2;
    }
    return { exitCode, report: payload };
  }

  async pdfLinksAudit(
    pdfPath: string,
    options: {
      strict?: boolean;
      flagMutableGitBlobs?: boolean;
      checkUnresolvedTexTokens?: boolean;
    } = {},
  ): Promise<{ exitCode: number; report: Record<string, unknown> }> {
    const absPath = resolve(pdfPath);
    const rawBytes = await readFile(absPath);
    const report = await auditPdfHyperlinks(
      new Uint8Array(rawBytes.buffer, rawBytes.byteOffset, rawBytes.byteLength),
      {
        filename: basename(absPath),
        flagMutableGitBlobs: Boolean(options.flagMutableGitBlobs),
        checkUnresolvedTexTokens: options.checkUnresolvedTexTokens !== false,
      },
    );
    const exitCode = options.strict && !report.clean ? 2 : 0;
    return { exitCode, report: report as unknown as Record<string, unknown> };
  }
}

export const PubBugAdapter = InProcessPubBugEngineAdapter;
