import { findUnifiedCase, STATIC_CASES } from "./ledger";
import { community } from "./store";

export async function readingCase(id: string) {
  if (/^C-[1-9]\d{0,12}$/.test(id)) {
    const item = findUnifiedCase(id, await community());
    return item?.origin === "community" && item.caseId === id ? item : undefined;
  }
  return STATIC_CASES.find(c => c.caseId === id || c.pbId === id);
}
