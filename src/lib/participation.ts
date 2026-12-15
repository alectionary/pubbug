export const channels = ["direct", "bunsen", "invite", "club", "x", "bluesky", "reddit", "github"] as const;
export const stages = ["visit", "club", "start", "finish", "draft", "signup", "share", "weekly", "review"] as const;
export function channel() {
  try {
    const via = new URLSearchParams(location.search).get("via");
    const saved = sessionStorage.getItem("pubbug-source");
    const source = channels.find(c => c === via) || channels.find(c => c === saved) ||
      (document.referrer.startsWith("https://bunsen.science/") ? "bunsen" : "direct");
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
      method: "POST", credentials: "omit", referrerPolicy: "no-referrer", keepalive: true,
      headers: { "content-type": "application/json" }, body: JSON.stringify({ stage, source }),
    }).catch(() => {});
  } catch {}
}
