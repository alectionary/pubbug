const el = (id) => document.getElementById(id);

function norm(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function renderWatched(watched, updates) {
  const list = el("watched-list");
  const counter = el("watched-count");
  const markReadBtn = el("watch-mark-read");
  list.replaceChildren();
  const byDoi = new Map((updates || []).map((u) => [norm(u.doi), u]));
  const ordered = watched.toSorted((a, b) => {
    const ua = byDoi.get(norm(a.doi))?.updatedAt || 0;
    const ub = byDoi.get(norm(b.doi))?.updatedAt || 0;
    return ub - ua || (b.addedAt || 0) - (a.addedAt || 0);
  });
  const unreadItems = ordered.filter((item) => byDoi.has(norm(item.doi)));
  const readItems = ordered.filter((item) => !byDoi.has(norm(item.doi)));
  const shown = [...unreadItems, ...readItems.slice(0, Math.max(0, 6 - unreadItems.length))];
  counter.textContent = watched.length
    ? unreadItems.length
      ? unreadItems.length + " unread · " + watched.length + " local"
      : watched.length + " local"
    : "";
  markReadBtn.hidden = unreadItems.length === 0;
  if (!watched.length) {
    const empty = document.createElement("p");
    empty.className = "watched-empty";
    empty.textContent = "Saved only in this browser. Never sent to PubBug.";
    list.append(empty);
    return;
  }
  for (const item of shown) {
    const update = byDoi.get(norm(item.doi));
    const row = document.createElement("div");
    row.className = update ? "watched-item has-update" : "watched-item";
    const info = document.createElement("div");
    info.className = "watched-info";
    const a = document.createElement("a");
    a.href = "https://pubbug.org/paper/" + encodeURIComponent(item.doi);
    a.target = "_blank";
    a.rel = "noreferrer";
    a.textContent = item.title || item.doi;
    info.append(a);
    if (update) {
      const note = document.createElement("span");
      note.className = "watched-update";
      note.textContent = "Updated · " + update.reason;
      info.append(note);
    }
    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "watched-remove";
    rm.setAttribute("aria-label", "Unwatch " + (item.title || item.doi));
    rm.textContent = "×";
    rm.onclick = async () => {
      rm.disabled = true;
      await chrome.runtime.sendMessage({ type: "watch-toggle", doi: item.doi }).catch(() => null);
      await show();
    };
    row.append(info, rm);
    list.append(row);
  }
}

function renderLiveAudit(box, id, data) {
  box.hidden = false;
  box.replaceChildren();
  const paper = data?.paper || {};
  const statFlags = (data?.statChecks || []).filter((s) => s.isDiscrepancy);
  const advFlags = data?.advancedChecks || [];
  const retractedRefs = paper.retractedReferences || [];
  const updates = paper.updates || [];

  const title = document.createElement("strong");
  if (paper.isRetracted) {
    title.className = "live-alert";
    title.textContent = "Retracted paper flagged";
  } else if (statFlags.length || advFlags.length || retractedRefs.length) {
    const total = statFlags.length + advFlags.length + retractedRefs.length;
    title.className = "live-alert";
    title.textContent = total + (total === 1 ? " automated lead found" : " automated leads found");
  } else {
    title.className = "live-ok";
    title.textContent = "No automated flags in scanned text";
  }
  box.append(title);

  const list = document.createElement("ul");
  if (updates.length) {
    const li = document.createElement("li");
    li.textContent = "Publisher notices: " + updates.map((u) => u.label || u.type).join(", ");
    list.append(li);
  }
  for (const ref of retractedRefs.slice(0, 3)) {
    const li = document.createElement("li");
    li.textContent = "Cites retracted work: " + (ref.title || ref.doi || "Retracted reference");
    list.append(li);
  }
  for (const item of statFlags.slice(0, 3)) {
    const li = document.createElement("li");
    const pStr = typeof item.computedP === "number" ? (item.computedP < 0.0001 ? "< 0.0001" : item.computedP.toFixed(4)) : "";
    li.textContent = item.raw + (pStr ? " → recomputed p = " + pStr : "");
    list.append(li);
  }
  for (const item of advFlags.slice(0, 3)) {
    const li = document.createElement("li");
    li.textContent = item.title || item.explanation || "Numerical discrepancy";
    list.append(li);
  }
  if (list.childNodes.length) box.append(list);

  const meta = document.createElement("small");
  meta.textContent = "Scanned: " + (paper.fullTextSource || "metadata") + (paper.totalReferencesChecked ? " · " + paper.totalReferencesChecked + " refs checked" : "");
  box.append(meta);

  const link = document.createElement("a");
  link.href = "https://pubbug.org/paper/" + encodeURIComponent(id);
  link.target = "_blank";
  link.rel = "noreferrer";
  link.textContent = "Open full PubBug paper record ↗";
  box.append(link);
}

async function runLiveCheck(id, btn, box) {
  btn.disabled = true;
  btn.textContent = "Checking paper…";
  box.hidden = false;
  box.textContent = "Sending only " + id + " to PubBug for automated checks…";
  try {
    const res = await fetch("https://pubbug.org/api/audit", {
      method: "POST",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: id.replace(/^10\.48550\/arxiv\./i, "arxiv:") }),
      signal: AbortSignal.timeout(25000),
    });
    const data = await res.json();
    if (!res.ok) {
      box.textContent = data?.error || "Could not check this paper right now.";
    } else {
      renderLiveAudit(box, id, data);
    }
  } catch {
    box.textContent = "Live check timed out or offline. Open PubBug to run the check.";
  } finally {
    btn.disabled = false;
    btn.textContent = "Run live check again";
  }
}

async function show() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const state = tab?.id
    ? await chrome.tabs.sendMessage(tab.id, "paper").catch(() => null)
    : null;
  const rows = state?.matches || [];
  const id = state?.identifier;
  const discuss = el("discuss");
  discuss.hidden = !id;
  if (id) {
    discuss.href = "https://pubbug.org/paper/" + encodeURIComponent(id) + "?ask=1#compose-comment";
  } else {
    discuss.removeAttribute("href");
  }
  el("audit").classList.toggle("secondary", Boolean(id));
  el("summary").textContent = rows.length
    ? "PubBug records on this paper"
    : id
      ? "Start a discussion"
      : state?.count
        ? "PubBug records in search results"
        : "No paper identified";
  el("results").replaceChildren();
  const detail = document.createElement("p");
  detail.textContent = id
    ? id
    : "Open a supported article or Google Scholar / PubMed results, or enter a DOI on PubBug.";
  el("results").append(detail);
  for (const row of rows) {
    const a = document.createElement("a");
    a.href =
      row.id.startsWith("D-") && row.doi
        ? "https://pubbug.org/paper/" +
          encodeURIComponent(row.doi) +
          "#comment-" +
          row.id.slice(2)
        : row.kind === "observation" && row.doi
          ? "https://pubbug.org/paper/" + encodeURIComponent(row.doi) + "#observations"
          : row.id.startsWith("CHK-")
            ? "https://pubbug.org/checks/" + encodeURIComponent(row.id.slice(4))
            : "https://pubbug.org/pcve/" + row.id;
    a.textContent = [row.label, row.title].filter(Boolean).join(" · ");
    a.target = "_blank";
    a.rel = "noreferrer";
    el("results").append(a);
  }
  const watchState = await chrome.runtime.sendMessage("watch-state").catch(() => ({ watched: [], watchUpdates: [] }));
  const watched = Array.isArray(watchState?.watched) ? watchState.watched : [];
  const watchUpdates = Array.isArray(watchState?.watchUpdates) ? watchState.watchUpdates : [];
  const markReadBtn = el("watch-mark-read");
  markReadBtn.onclick = async () => {
    markReadBtn.disabled = true;
    await chrome.runtime.sendMessage("watch-ack").catch(() => null);
    if (tab?.id) {
      chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: "#006553" }).catch(() => {});
      chrome.action.setBadgeText({ tabId: tab.id, text: state?.count ? String(state.count) : "" }).catch(() => {});
    }
    await show();
    markReadBtn.disabled = false;
  };
  renderWatched(watched, watchUpdates);
  const watchBtn = el("watch-btn");
  const liveBtn = el("live-check");
  const liveBox = el("live-check-out");
  if (id) {
    if (liveBtn && liveBox) {
      liveBtn.hidden = false;
      liveBtn.textContent = "Run live check here";
      liveBtn.onclick = () => void runLiveCheck(id, liveBtn, liveBox);
    }
    el("audit").href =
      "https://pubbug.org/audit?q=" +
      encodeURIComponent(id.replace(/^10\.48550\/arxiv\./, "arxiv:"));
    el("audit").textContent = "Run automated checks ↗";
    if (el("lab")) {
      el("lab").href =
        "https://pubbug.org/lab?q=" +
        encodeURIComponent(id.replace(/^10\.48550\/arxiv\./, "arxiv:"));
      el("lab").textContent = "Inspect in Forensic Lab ↗";
    }
    const key = norm(id);
    const active = watched.some((w) => norm(w.doi) === key);
    watchBtn.hidden = false;
    watchBtn.textContent = active ? "Watching" : "Watch paper";
    watchBtn.setAttribute("aria-pressed", active ? "true" : "false");
    watchBtn.onclick = async () => {
      watchBtn.disabled = true;
      await chrome.runtime
        .sendMessage({
          type: "watch-toggle",
          doi: id,
          title: rows[0]?.paperTitle || state?.paperTitle || id,
          keys: [...new Set([...(state?.keys || []), ...(rows[0]?.keys || [])])],
        })
        .catch(() => null);
      await show();
      watchBtn.disabled = false;
    };
  } else {
    if (liveBtn && liveBox) {
      liveBtn.hidden = true;
      liveBtn.onclick = null;
      liveBox.hidden = true;
    }
    el("audit").href = "https://pubbug.org/audit";
    el("audit").textContent = "Check a paper ↗";
    el("lab").href = "https://pubbug.org/lab";
    el("lab").textContent = "Open in Forensic Lab ↗";
    watchBtn.hidden = true;
    watchBtn.onclick = null;
  }
  if (id && !rows.length)
    detail.append(" · No match in this index. You can ask a question before anyone has published a check.");
  const { synced } = await chrome.storage.local.get("synced");
  el("status").textContent = synced
    ? "Index updated " + new Date(synced).toLocaleDateString()
    : "Using bundled findings";
}
el("refresh").onclick = async () => {
  el("refresh").disabled = true;
  const ok = await chrome.runtime.sendMessage("refresh").catch(() => false);
  await show();
  if (!ok) el("status").textContent = "Offline · keeping saved findings";
  el("refresh").disabled = false;
};
show().catch(() => {
  el("status").textContent = "Could not load findings. Try refreshing.";
});
