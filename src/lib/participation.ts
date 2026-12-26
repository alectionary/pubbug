export const channels = ["direct", "bunsen", "invite", "club", "x", "bluesky", "reddit", "github", "google", "bing"] as const;
export const journey = ["feed","opened","finding","writing","ready","published_review","source_hard","unclear","too_much","clear","paper_search","no_match","story_end","searching","paper_open","evidence_open","review_open","match","agent_open","follow","return_day","home_checker_paste","home_checker_fix","follow_topic","following_unread_click","random_click","paper_completed","paper_new","paper_return","decision_changed","map_link","map_prompt","map_resume","map_import","map_published"] as const;
export const stages = ["visit", "club", "start", "finish", "draft", "signup", "share", "weekly", "review", "replay", "control", "workbook", ...journey] as const;
export function referral(raw: string) {
  try {
    const host = new URL(raw).hostname.replace(/^www\./, "");
    if (/^google\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(host) || host === "scholar.google.com") return "google";
    if (["x.com", "t.co", "twitter.com", "mobile.twitter.com"].includes(host)) return "x";
    if (host === "bsky.app") return "bluesky";
    if (host === "bunsen.science") return "bunsen";
    if (host === "github.com") return "github";
    if (host === "bing.com") return "bing";
    if (host === "reddit.com" || host.endsWith(".reddit.com")) return "reddit";
  } catch {
    return undefined;
  }
  return undefined;
}
export function channel() {
  try {
    const via = new URLSearchParams(location.search).get("via");
    const saved = sessionStorage.getItem("pubbug-source");
    const source = channels.find(c => c === via) || channels.find(c => c === saved) || referral(document.referrer) || "direct";
    sessionStorage.setItem("pubbug-source", source);
    return source;
  } catch {
    return "direct";
  }
}
function eventKey(source: string, stage: string) {
  return ["pubbug-count", new Date().toISOString().slice(0,10), source, stage].join("/");
}

export function count(stage: typeof stages[number]) {
  void recordEvent(stage);
}

export async function recordEvent(stage: typeof stages[number], localKey = "") {
  if (navigator.webdriver || navigator.doNotTrack === "1") return false;
  try {
    const source = channel();
    const key = eventKey(source,stage) + localKey;
    if (sessionStorage.getItem(key)) return true;
    sessionStorage.setItem(key, "1");
    const response = await fetch("/api/participation", {
      method: "POST", credentials: "omit", referrerPolicy: "origin", keepalive: true,
      headers: { "content-type": "application/json" }, body: JSON.stringify({ stage, source }),
    }).catch(() => null);
    if (response?.ok) return true;
    sessionStorage.removeItem(key);
  } catch {}
  return false;
}

export async function paperCompleted(identifier: string) {
  if (!identifier || navigator.webdriver || navigator.doNotTrack === "1") return;
  const normalized = identifier.toLowerCase().trim();
  if (normalized.includes("10.1038/s41467-024-52161-4")) return;
  count("paper_completed");
  try {
    const day = new Date().toISOString().slice(0,10);
    const previous = localStorage.getItem("pubbug-last-check");
    if (previous && previous < day) count("paper_return");
    localStorage.setItem("pubbug-last-check", day);
    const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(normalized));
    const key = "pubbug-paper-" + Array.from(new Uint8Array(digest)).join(".");
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key,"1");
      if (!await recordEvent("paper_new", key)) sessionStorage.removeItem(key);
    }
  } catch {}
}

export function readingAction(href: string, sourceContext: boolean) {
  if (href === "#verify" || href === "#repeat") return "review_open";
  if (["#case-evidence", "#calculation", "#replay"].includes(href)) return "evidence_open";
  if (sourceContext && /^https?:\/\//i.test(href)) return "evidence_open";
  return null;
}

export function progress(stage: "paper_open" | "review_open" | "evidence_open" | "finding" | "story_end" | "writing" | "ready" | "published_review") {
  if (navigator.webdriver || navigator.doNotTrack === "1") return;
  try {
    const seen = (step: string) => sessionStorage.getItem(eventKey(channel(),step));
    if (stage === "finding" && seen("feed")) count("opened");
    const previous = { paper_open: "searching", review_open: "finding", evidence_open: "finding", finding: "", story_end: "finding", writing: "finding", ready: "writing", published_review: "ready" }[stage];
    if (!previous || seen(previous)) count(stage);
  } catch {}
}
