import { records } from "./challenge";
import { discussionIndex } from "./domain/discussion-search";
import { STATIC_CASES } from "./ledger";
import { community } from "./store";

export async function discussionResults() {
  const data = await community();
  return discussionIndex(records(data), STATIC_CASES, Date.now());
}
