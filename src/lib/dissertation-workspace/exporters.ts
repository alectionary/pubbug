import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  buildAiDisclosure,
  FORMAT_DEFAULTS,
  generateCodecheckCertificateHtml,
  generateCodecheckYaml,
  generateSsdeReadmeMarkdown,
  renderStandardArtifact,
  type ExportFormat,
} from "./exporters-core";
import { getProjectStatus } from "./project-status";
import type { WorkspaceStatus } from "./types";

export {
  buildAiDisclosure,
  FORMAT_DEFAULTS,
  generateCodecheckCertificateHtml,
  generateCodecheckYaml,
  generateSsdeReadmeMarkdown,
  renderStandardArtifact,
};

export async function exportStandardArtifact(
  projectDir: string,
  options: { format?: string; outPath?: string; status?: WorkspaceStatus } = {},
): Promise<{
  format: ExportFormat;
  outPath: string;
  content: string;
  bytes: number;
}> {
  const format = options.format;
  if (!format || !Object.prototype.hasOwnProperty.call(FORMAT_DEFAULTS, format)) {
    throw new Error(
      `Unsupported export format "${format}". Expected one of: ${Object.keys(FORMAT_DEFAULTS).join(", ")}.`,
    );
  }

  const resolvedStatus = options.status || (await getProjectStatus(projectDir));
  const rendered = renderStandardArtifact(resolvedStatus, { format, projectDir });

  const target = resolve(projectDir, options.outPath || rendered.defaultFilename);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, rendered.content, "utf8");

  return {
    format: rendered.format,
    outPath: target,
    content: rendered.content,
    bytes: rendered.bytes,
  };
}
