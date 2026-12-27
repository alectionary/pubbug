import { inspect } from "../notebook/check";
import type { Source } from "@/lib/author-review";
import {
  COMPANION_PROMPT_LIMIT,
  accepted,
  activeCompanion,
  approveCompanion,
  defaultCompanionProvider,
  extractDocxXmlText,
  fitCompanionPrompt,
  inspectLocalSourcesAsync,
  inspectLocalSourcesWith,
  pair,
  read,
  readyCompanionProviders,
  send,
  splitPdfPages,
  type CompanionSession,
  type LocalSourceFinding,
  type SendTarget,
} from "./connection-async";

export {
  COMPANION_PROMPT_LIMIT,
  accepted,
  activeCompanion,
  approveCompanion,
  defaultCompanionProvider,
  extractDocxXmlText,
  fitCompanionPrompt,
  inspectLocalSourcesAsync,
  pair,
  read,
  readyCompanionProviders,
  send,
  splitPdfPages,
  type CompanionSession,
  type LocalSourceFinding,
  type SendTarget,
};

export function inspectLocalSources(files: Source[]) {
  return inspectLocalSourcesWith(files, inspect);
}
