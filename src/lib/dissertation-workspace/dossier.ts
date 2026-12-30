import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { DEFAULT_DOSSIER_FILENAME, renderDossierMarkdown } from "./dossier-core";
import { getProjectStatus } from "./project-status";

export { DEFAULT_DOSSIER_FILENAME, renderDossierMarkdown };

export async function generateDossierMarkdown(projectDir: string): Promise<string> {
  const status = await getProjectStatus(projectDir);
  return renderDossierMarkdown(status);
}

export async function exportDossier(
  projectDir: string,
  outPath?: string,
): Promise<{ outPath: string; markdown: string }> {
  const md = await generateDossierMarkdown(projectDir);
  const target = resolve(projectDir, outPath || DEFAULT_DOSSIER_FILENAME);
  await writeFile(target, md, "utf8");
  return { outPath: target, markdown: md };
}
