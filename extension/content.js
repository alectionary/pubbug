(() => {
  const pubmed = location.hostname === "pubmed.ncbi.nlm.nih.gov";
  const pmc = location.hostname === "pmc.ncbi.nlm.nih.gov";
  const base = "https://pubbug.org";
  const byKey = new Map();
  const dismissed = new Set();
  let current = { keys: [], matches: [] },
    signature = "",
    box,
    timer;
  function doi(value) {
    const normalized = value
      ?.trim()
      .toLowerCase()
      .replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/, "");
    return /^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/.test(normalized)
      ? normalized
      : null;
  }
  function identify() {
    const keys = [];
    if (pubmed) {
      const id = location.pathname.match(/^\/(\d{5,9})\/?$/)?.[1];
      if (!id) return keys;
      keys.push("pmid:" + id);
    }
    if (pmc) {
      const id = location.pathname.match(/^\/articles\/(PMC\d+)(?:\/|$)/i)?.[1];
      if (!id) return keys;
      keys.push(id.toLowerCase());
    }
    const citationDoi = [
      ...document.querySelectorAll('head meta[name="citation_doi" i]'),
    ]
      .map((m) => doi(m.content))
      .filter(Boolean);
    const otherMetas = [
      ...document.querySelectorAll(
        'head meta[name="dc.identifier" i],head meta[name="dc.identifier.doi" i],head meta[name="prism.doi" i]',
      ),
    ]
      .map((m) => doi(m.content))
      .filter(Boolean);
    const pageDois = [];
    if (pubmed)
      pageDois.push(
        doi(
          document.querySelector(".full-view .identifiers .doi .id-link")
            ?.textContent,
        ),
      );
    if (location.hostname === "doi.org")
      pageDois.push(doi(location.pathname.slice(1)));
    if (location.hostname === "journals.plos.org")
      pageDois.push(doi(new URLSearchParams(location.search).get("id")));
    const primary = [...new Set(pageDois.filter(Boolean))];
    const uniqueCitation = [...new Set(citationDoi)];
    const uniqueOther = [...new Set(otherMetas)];
    const picked =
      primary.length === 1
        ? primary[0]
        : uniqueCitation.length === 1
          ? uniqueCitation[0]
          : uniqueOther.length === 1
            ? uniqueOther[0]
            : null;
    if (picked) keys.unshift(picked);
    if (location.hostname === "arxiv.org") {
      const id = location.pathname.match(
        /^\/(?:abs|html)\/(\d{4}\.\d{4,5})(?:v\d+)?\/?$/,
      )?.[1];
      if (id) keys.push("10.48550/arxiv." + id);
    }
    return keys;
  }
  function matches(keys) {
    return [
      ...new Map(
        keys.flatMap((k) => byKey.get(k) || []).map((r) => [r.id, r]),
      ).values(),
    ];
  }
  function link(r) {
    return base + "/pcve/" + r.id;
  }
  function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }
  function anchor(r, text) {
    const a = element("a", text);
    a.href = link(r);
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }
  function render() {
    const keys = identify(),
      rows = matches(keys);
    const next = JSON.stringify([keys, rows]);
    let count = rows.length;
    if (pubmed && !keys.length) {
      for (const el of document.querySelectorAll("article.full-docsum")) {
        const id =
          el.querySelector(".docsum-pmid")?.textContent.trim() ||
          el.querySelector("a.docsum-title")?.dataset.articleId;
        const hits = matches(["pmid:" + id]);
        const old = el.querySelector("[data-pubbug-results]");
        const stamp = JSON.stringify(hits);
        count += hits.length;
        if (old?.dataset.pubbugResults === stamp) continue;
        old?.remove();
        if (!hits.length) continue;
        const slot = document.createElement("div");
        slot.dataset.pubbugResults = stamp;
        for (const hit of hits) {
          const a = anchor(
            hit,
            "PubBug · " +
              (hit.corrected
                ? "Corrected · "
                : hit.challenged
                  ? "Challenge published · "
                  : "") +
              hit.title +
              " ↗",
          );
          a.style.cssText =
            "display:block;color:#006553;font:600 14px/1.5 system-ui;margin:6px 0";
          slot.append(a);
        }
        (el.querySelector(".docsum-content") || el).append(slot);
      }
    }
    if (current.count !== count)
      chrome.runtime.sendMessage({ count }).catch(() => {});
    current = { keys, matches: rows, count };
    if (signature === next && (!box || box.isConnected)) return;
    signature = next;
    box?.remove();
    box = undefined;
    if (!rows.length || dismissed.has(keys.join())) return;
    box = document.createElement("div");
    box.dataset.pubbug = "finding";
    const shadow = box.attachShadow({ mode: "open" });
    const style = element(
      "style",
      `:host{all:initial;position:fixed;bottom:18px;right:18px;z-index:2147483646;width:min(365px,calc(100vw - 36px));color:#132e3b;font:15px/1.45 system-ui;text-align:left}section{background:white;border:1px solid #adcbc6;border-top:4px solid #006553;padding:16px 19px;border-radius:12px;box-shadow:0 6px 32px #102e3d30;max-height:42vh;overflow:auto}b,a{color:#006553}button{float:right;border:0;background:#edf7f4;color:#006553;border-radius:50%;font:20px/28px system-ui;width:30px;cursor:pointer}p{font:600 20px/1.2 Georgia;margin:9px 0}a{font-weight:600}small{display:block;color:#52666e;margin-top:8px}article+article{border-top:1px solid #ccc;margin-top:14px;padding-top:10px}`,
    );
    const card = element("section", "");
    card.setAttribute("aria-label", "PubBug findings");
    const close = element("button", "×");
    close.setAttribute("aria-label", "Dismiss PubBug");
    close.onclick = () => {
      dismissed.add(keys.join());
      box.remove();
    };
    card.append(
      close,
      element(
        "b",
        "PubBug · " +
          rows.length +
          (rows.length === 1 ? " finding" : " findings"),
      ),
    );
    for (const row of rows) {
      const entry = element("article", "");
      entry.append(
        element(
          "small",
          row.id +
            (row.corrected
              ? " · Corrected"
              : row.challenged
                ? " · Challenge published"
                : ""),
        ),
        element("p", row.title),
        anchor(row, "Inspect calculation ↗"),
      );
      card.append(entry);
    }
    shadow.append(style, card);
    document.body.append(box);
  }
  function update(rows) {
    byKey.clear();
    for (const row of rows)
      for (const k of row.keys) {
        if (!byKey.has(k)) byKey.set(k, []);
        byKey.get(k).push(row);
      }
    render();
  }
  chrome.runtime.onMessage.addListener((msg, _, send) => {
    if (msg === "paper") {
      render();
      send(current);
    }
  });
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.rows) update(changes.rows.newValue || []);
  });
  chrome.runtime
    .sendMessage("index")
    .then(update)
    .catch(() => {});
  function queue() {
    clearTimeout(timer);
    timer = setTimeout(render, 180);
  }
  const observer = new MutationObserver(queue);
  observer.observe(document.head, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["content", "href"],
  });
  if (pubmed)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  addEventListener("pageshow", queue);
  addEventListener("popstate", queue);
  window.navigation?.addEventListener("navigatesuccess", queue);
})();
