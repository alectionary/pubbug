const el = (id) => document.getElementById(id);
async function show() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const state = tab?.id
    ? await chrome.tabs.sendMessage(tab.id, "paper").catch(() => null)
    : null;
  const rows = state?.matches || [];
  el("summary").textContent = rows.length
    ? "PubBug records on this paper"
    : state?.keys.length
      ? "No matching record yet"
      : state?.count
        ? "Findings marked in search results"
        : "No paper identified";
  el("results").replaceChildren();
  const detail = document.createElement("p");
  detail.textContent = state?.keys.length
    ? state.keys[0]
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
        : row.id.startsWith("CHK-")
          ? "https://pubbug.org/checks/" + encodeURIComponent(row.id.slice(4))
          : "https://pubbug.org/pcve/" + row.id;
    a.textContent =
      (row.corrected
        ? "Corrected · "
        : row.challenged
          ? "Challenge published · "
          : row.kind === "comment"
            ? "Comment · "
            : row.kind === "check"
              ? "Open check · "
              : "") + row.title;
    a.target = "_blank";
    a.rel = "noreferrer";
    el("results").append(a);
  }
  const id =
    state?.keys.find((k) => !k.startsWith("pmc")) ??
    rows[0]?.doi ??
    rows[0]?.keys.find((k) => k.startsWith("10."));
  if (id) {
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
    el("discuss").href =
      "https://pubbug.org/paper/" + encodeURIComponent(id);
    el("discuss").textContent = "Open dossier & comment ↗";
  }
  if (state?.keys.length && !rows.length)
    detail.append(
      " · Coverage is incomplete. An absent finding does not establish accuracy.",
    );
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
show();
