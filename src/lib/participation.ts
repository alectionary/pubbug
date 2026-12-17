export const channels = ["direct", "bunsen", "invite", "club", "x", "bluesky", "reddit", "github", "google", "bing"] as const;
export const stages = ["visit", "club", "start", "finish", "draft", "signup", "share", "weekly", "review", "replay", "control", "workbook"] as const;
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
export function count(stage: typeof stages[number]) {
  if (navigator.webdriver || navigator.doNotTrack === "1") return;
  try {
    const source = channel();
    const key = ["pubbug-count", new Date().toISOString().slice(0, 10), source, stage].join("/");
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    fetch("/api/participation", {
      method: "POST", credentials: "omit", referrerPolicy: "origin", keepalive: true,
      headers: { "content-type": "application/json" }, body: JSON.stringify({ stage, source }),
    }).catch(() => {});
  } catch {}
}
