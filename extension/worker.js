const endpoint = "https://pubbug.org/api/extension";
const base = "https://pubbug.org";

function normDoi(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function matchRows(rows, doi, keys) {
  const target = new Set([doi, ...(Array.isArray(keys) ? keys : [])].map(normDoi).filter(Boolean));
  return rows.filter((r) => {
    if (r.doi && target.has(normDoi(r.doi))) return true;
    return Array.isArray(r.keys) && r.keys.some((k) => target.has(normDoi(k)));
  });
}

function rowSignature(matched) {
  return matched
    .map((r) => [r.id, r.status || "", r.revision || "", r.corrected ? 1 : 0, r.challenged ? 1 : 0].join(":"))
    .toSorted()
    .join("|");
}

async function loadRows() {
  const data = await chrome.storage.local.get("rows");
  if (Array.isArray(data.rows) && data.rows.length) return data.rows;
  return await (await fetch(chrome.runtime.getURL("index.json"))).json();
}

async function syncGlobalBadge(watchUpdates) {
  const count = Array.isArray(watchUpdates) ? watchUpdates.length : 0;
  await chrome.action.setBadgeBackgroundColor({ color: count ? "#2f5cf0" : "#006553" }).catch(() => {});
  await chrome.action.setBadgeText({ text: count ? String(count) : "" }).catch(() => {});
}

async function diffWatches(rows) {
  const state = await chrome.storage.local.get(["watched", "watchSnapshots", "watchUpdates"]);
  const watched = Array.isArray(state.watched) ? state.watched : [];
  const snapshots = state.watchSnapshots && typeof state.watchSnapshots === "object" ? { ...state.watchSnapshots } : {};
  const existing = Array.isArray(state.watchUpdates) ? state.watchUpdates : [];
  const byDoi = new Map(existing.map((u) => [normDoi(u.doi), u]));
  const now = Date.now();
  for (const w of watched) {
    const key = normDoi(w.doi);
    if (!key) continue;
    const matched = matchRows(rows, key, w.keys);
    const sig = rowSignature(matched);
    const ids = matched.map((r) => r.id).toSorted();
    const prev = snapshots[key];
    if (prev && prev.signature !== sig) {
      const prevIds = new Set(Array.isArray(prev.ids) ? prev.ids : []);
      const added = ids.filter((id) => !prevIds.has(id)).length;
      const latestStatus = matched.find((r) => r.corrected)?.status || matched[0]?.status || "";
      const reason = added > 0
        ? added === 1 ? "1 new PubBug record" : added + " new PubBug records"
        : latestStatus ? "Status updated · " + latestStatus : "Record updated";
      byDoi.set(key, {
        doi: key,
        title: w.title || matched[0]?.paperTitle || key,
        reason,
        updatedAt: now,
        url: base + "/paper/" + encodeURIComponent(key),
      });
    }
    snapshots[key] = { signature: sig, ids };
  }
  const active = new Set(watched.map((w) => normDoi(w.doi)));
  const watchUpdates = [...byDoi.values()].filter((u) => active.has(normDoi(u.doi))).toSorted((a, b) => b.updatedAt - a.updatedAt);
  await chrome.storage.local.set({ watchSnapshots: snapshots, watchUpdates });
  await syncGlobalBadge(watchUpdates);
  return watchUpdates;
}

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
    await diffWatches(rows);
    return true;
  } catch {
    return false;
  }
}

async function toggleWatch(payload) {
  const key = normDoi(payload?.doi);
  if (!key) return { watching: false, watched: [], watchUpdates: [] };
  const state = await chrome.storage.local.get(["watched", "watchSnapshots", "watchUpdates"]);
  const watched = Array.isArray(state.watched) ? state.watched : [];
  const snapshots = state.watchSnapshots && typeof state.watchSnapshots === "object" ? { ...state.watchSnapshots } : {};
  let watchUpdates = Array.isArray(state.watchUpdates) ? state.watchUpdates : [];
  const exists = watched.some((w) => normDoi(w.doi) === key);
  let nextWatched;
  if (exists) {
    nextWatched = watched.filter((w) => normDoi(w.doi) !== key);
    delete snapshots[key];
    watchUpdates = watchUpdates.filter((u) => normDoi(u.doi) !== key);
  } else {
    const keys = [...new Set([key, ...(Array.isArray(payload.keys) ? payload.keys : [])].map(normDoi).filter(Boolean))];
    const rows = await loadRows().catch(() => []);
    const matched = matchRows(rows, key, keys);
    snapshots[key] = { signature: rowSignature(matched), ids: matched.map((r) => r.id).toSorted() };
    nextWatched = [
      { doi: key, title: typeof payload.title === "string" && payload.title.trim() ? payload.title.trim() : matched[0]?.paperTitle || key, keys, addedAt: Date.now() },
      ...watched,
    ];
  }
  await chrome.storage.local.set({ watched: nextWatched, watchSnapshots: snapshots, watchUpdates });
  await syncGlobalBadge(watchUpdates);
  return { watching: !exists, watched: nextWatched, watchUpdates };
}

async function schedule() {
  await chrome.alarms.create("index", { periodInMinutes: 720 });
  await refresh();
}
chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "index") void refresh();
});
chrome.runtime.onMessage.addListener((message, sender, send) => {
  if (message === "index") {
    loadRows()
      .then(send)
      .catch(() => send([]));
    return true;
  }
  if (message === "refresh" && !sender.tab) {
    refresh().then(send, () => send(false));
    return true;
  }
  if (message === "watch-state") {
    chrome.storage.local
      .get(["watched", "watchUpdates"])
      .then((data) =>
        send({
          watched: Array.isArray(data.watched) ? data.watched : [],
          watchUpdates: Array.isArray(data.watchUpdates) ? data.watchUpdates : [],
        }),
      )
      .catch(() => send({ watched: [], watchUpdates: [] }));
    return true;
  }
  if (message && typeof message === "object" && message.type === "watch-toggle") {
    toggleWatch(message)
      .then(send)
      .catch(() => send({ watching: false, watched: [], watchUpdates: [] }));
    return true;
  }
  if (message === "watch-ack" && !sender.tab) {
    chrome.storage.local
      .set({ watchUpdates: [] })
      .then(() => syncGlobalBadge([]))
      .then(() => send({ watchUpdates: [] }))
      .catch(() => send({ watchUpdates: [] }));
    return true;
  }
  if (sender.tab && Number.isInteger(message.count)) {
    const tabId = sender.tab.id;
    chrome.storage.local
      .get("watchUpdates")
      .then((data) => {
        const unread = Array.isArray(data.watchUpdates) ? data.watchUpdates.length : 0;
        if (message.count > 0) {
          chrome.action.setBadgeBackgroundColor({ tabId, color: "#006553" }).catch(() => {});
          chrome.action.setBadgeText({ tabId, text: String(message.count) }).catch(() => {});
        } else if (unread > 0) {
          chrome.action.setBadgeBackgroundColor({ tabId, color: "#2f5cf0" }).catch(() => {});
          chrome.action.setBadgeText({ tabId, text: String(unread) }).catch(() => {});
        } else {
          chrome.action.setBadgeText({ tabId, text: "" }).catch(() => {});
        }
        return null;
      })
      .catch(() => {
        chrome.action.setBadgeBackgroundColor({ tabId, color: "#006553" }).catch(() => {});
        chrome.action.setBadgeText({ tabId, text: message.count ? String(message.count) : "" }).catch(() => {});
      });
  }
});
