const endpoint = "https://pubbug.org/api/extension";
async function refresh() {
  try {
    const res = await fetch(endpoint, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return false;
    const rows = await res.json();
    if (
      !Array.isArray(rows) ||
      !rows.length ||
      rows.some(
        (r) =>
          !r ||
          !/^(?:(?:PB|C|D)-\d+|CHK-[a-z0-9-]+)$/.test(r.id) ||
          typeof r.title !== "string" ||
          !Array.isArray(r.keys) ||
          !r.keys.every((k) => typeof k === "string"),
      )
    )
      return false;
    await chrome.storage.local.set({ rows, synced: Date.now() });
    return true;
  } catch {
    return false;
  }
}
async function schedule() {
  await chrome.alarms.create("index", { periodInMinutes: 720 });
  await refresh();
}
chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "index") refresh();
});
chrome.runtime.onMessage.addListener((message, sender, send) => {
  if (message === "index") {
    chrome.storage.local
      .get("rows")
      .then(
        async (data) =>
          data.rows ||
          (await (await fetch(chrome.runtime.getURL("index.json"))).json()),
      )
      .then(send)
      .catch(() => send([]));
    return true;
  }
  if (message === "refresh" && !sender.tab) {
    refresh().then(send);
    return true;
  }
  if (sender.tab && Number.isInteger(message.count)) {
    const tabId = sender.tab.id;
    chrome.action
      .setBadgeBackgroundColor({ tabId, color: "#006553" })
      .catch(() => {});
    chrome.action
      .setBadgeText({ tabId, text: message.count ? String(message.count) : "" })
      .catch(() => {});
  }
});
