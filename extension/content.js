(() => {
  const pubmed = location.hostname === "pubmed.ncbi.nlm.nih.gov";
  const pmc = location.hostname === "pmc.ncbi.nlm.nih.gov";
  const scholar = /^scholar\.google\./i.test(location.hostname);
  const europepmc = location.hostname === "europepmc.org";
  const preprintHost = /^(?:www\.)?(?:bio|med)rxiv\.org$/i.test(location.hostname);
  const base = "https://pubbug.org";
  const byKey = new Map();
  const byTitle = new Map();
  const dismissed = new Set();
  let watchedDois = new Set();
  let current = { keys: [], matches: [], count: 0, paperTitle: "" },
    signature = "",
    box,
    timer;
  function normTitle(t) {
    return (t || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }
  function doi(value) {
    const normalized = value
      ?.trim()
      .toLowerCase()
      .replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/, "");
    return /^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/.test(normalized)
      ? normalized
      : null;
  }
  function keysFromUrl(href) {
    const found = [];
    if (!href) return found;
    const d = href.match(/(10\.\d{4,9}\/[-._;()/:a-z0-9]+)/i)?.[1];
    if (d) found.push(d.toLowerCase().replace(/[.,;)\]]+$/, ""));
    const p = href.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d{5,9})/i)?.[1];
    if (p) found.push("pmid:" + p);
    const pm = href.match(/\/(PMC\d+)(?:\/|$)/i)?.[1];
    if (pm) found.push(pm.toLowerCase());
    const ax = href.match(/arxiv\.org\/(?:abs|pdf|html)\/(\d{4}\.\d{4,5})/i)?.[1];
    if (ax) found.push("10.48550/arxiv." + ax);
    return found;
  }
  function identify() {
    const keys = [];
    if (scholar) return keys;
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
    if (europepmc) {
      const m = location.pathname.match(/\/article\/(?:med|MED)\/(\d{5,9})/i)?.[1];
      if (m) keys.push("pmid:" + m);
      const pm = location.pathname.match(/\/article\/(?:pmc|PMC)\/(PMC\d+)/i)?.[1];
      if (pm) keys.push(pm.toLowerCase());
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
    const pathDoi = location.pathname.match(/\/doi\/(?:(?:abs|full|pdf|epdf)\/)?(10\.\d{4,9}\/[^?#]+)/i)?.[1];
    if (pathDoi) {
      try {
        pageDois.push(doi(decodeURIComponent(pathDoi)));
      } catch {
        pageDois.push(null);
      }
    }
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
    return [...new Set(keys)];
  }
  function matches(keys, titleKey = "") {
    const combined = [
      ...keys.flatMap((k) => byKey.get(k) || []),
      ...(titleKey && titleKey.length >= 24 ? byTitle.get(titleKey) || [] : []),
    ];
    return [...new Map(combined.map((r) => [r.id, r])).values()].toSorted(
      (a, b) => (a.kind !== "comment" ? 1 : a.reader === true ? 0 : 2) -
        (b.kind !== "comment" ? 1 : b.reader === true ? 0 : 2) ||
        (a.kind === "comment" && b.kind === "comment" ? Number(b.id.slice(2)) - Number(a.id.slice(2)) : 0),
    );
  }
  function label(row) {
    if (row.status === "retracted") return "Retracted";
    if (row.corrected || row.status === "corrected") return "Corrected";
    if (row.challenged || row.status === "disputed") return "Challenge published";
    if (row.status === "reproduced") return "Reproduced";
    if (row.kind === "observation") return "Audited observation";
    if (row.kind === "check") return "Open check";
    if (row.kind !== "comment") return "";
    if (row.reader === false) return "Review activity";
    if (row.reader !== true) return "Comment";
    if (row.replyTo) return "Reader reply";
    return /[?？؟]/u.test(row.title.replace(/https?:\/\/\S+/gi, "")) ? "Reader question" : "Reader comment";
  }
  function toneFor(rows) {
    if (rows.some((r) => r.status === "retracted")) {
      return { accent: "#b91c1c", bg: "#fef2f2", ink: "#991b1b" };
    }
    if (rows.some((r) => r.corrected || r.status === "corrected")) {
      return { accent: "#006553", bg: "#ecfdf5", ink: "#065f46" };
    }
    if (rows.some((r) => r.challenged || r.status === "disputed")) {
      return { accent: "#b45309", bg: "#fffbeb", ink: "#92400e" };
    }
    return { accent: "#2f5cf0", bg: "#e5ecff", ink: "#294fd1" };
  }
  function link(r) {
    if (r.id.startsWith("D-") && r.doi)
      return base + "/paper/" + encodeURIComponent(r.doi) + "#comment-" + r.id.slice(2);
    if (r.kind === "observation" && r.doi)
      return base + "/paper/" + encodeURIComponent(r.doi) + "#observations";
    if (r.id.startsWith("CHK-"))
      return base + "/checks/" + encodeURIComponent(r.id.slice(4));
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
  function injectInline(container, hits) {
    const old = container.querySelector("[data-pubbug-results]");
    const stamp = JSON.stringify(hits);
    if (old?.dataset.pubbugResults === stamp) return;
    old?.remove();
    if (!hits.length) return;
    const slot = document.createElement("div");
    const tone = toneFor(hits);
    slot.dataset.pubbugResults = stamp;
    slot.style.cssText =
      `margin:6px 0;padding:7px 11px;background:${tone.bg};border-left:3px solid ${tone.accent};border-radius:0 6px 6px 0`;
    for (const hit of hits) {
      const a = anchor(hit, ["PubBug", label(hit), hit.title].filter(Boolean).join(" · ") + " ↗");
      a.style.cssText =
        `display:block;color:${tone.ink};font:600 13.5px/1.45 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;margin:2px 0;text-decoration:none`;
      slot.append(a);
    }
    container.append(slot);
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
        count += hits.length;
        injectInline(el.querySelector(".docsum-content") || el, hits);
      }
    }
    if (scholar) {
      for (const el of document.querySelectorAll(".gs_r.gs_or.gs_scl")) {
        const titleNode = el.querySelector("h3.gs_rt a, h3.gs_rt");
        const titleKey = normTitle(
          titleNode?.textContent?.replace(/^\[[^\]]+\]\s*/, "") || "",
        );
        const hrefKeys = [
          ...el.querySelectorAll("a[href]"),
        ].flatMap((a) => keysFromUrl(a.href));
        const hits = matches(hrefKeys, titleKey);
        count += hits.length;
        injectInline(el.querySelector(".gs_ri") || el, hits);
      }
    }
    if (europepmc && !keys.length) {
      for (const el of document.querySelectorAll(".result-item, li.search-result")) {
        const titleKey = normTitle(el.querySelector("h3, h4, .result-title")?.textContent || "");
        const hrefKeys = [...el.querySelectorAll("a[href]")].flatMap((a) => keysFromUrl(a.href));
        const hits = matches(hrefKeys, titleKey);
        count += hits.length;
        injectInline(el, hits);
      }
    }
    if (preprintHost && !keys.length) {
      for (const el of document.querySelectorAll(".highwire-article-citation")) {
        const titleKey = normTitle(el.querySelector(".highwire-cite-title")?.textContent || "");
        const hrefKeys = [...el.querySelectorAll("a[href]")].flatMap((a) => keysFromUrl(a.href));
        const hits = matches(hrefKeys, titleKey);
        count += hits.length;
        injectInline(el, hits);
      }
    }
    const pageTitle = (
      document.querySelector('head meta[name="citation_title" i]')?.content ||
      document.title ||
      ""
    ).trim();
    if (current.count !== count)
      chrome.runtime.sendMessage({ count }).catch(() => {});
    const dossierDoi = keys.find((key) => key.startsWith("10.")) ||
      rows.find((row) => row.doi)?.doi || keys.find((key) => key.startsWith("pmid:"));
    current = {
      keys,
      matches: rows.map((row) => ({ ...row, label: label(row) })),
      count,
      paperTitle: pageTitle,
      identifier: dossierDoi,
    };
    if (signature === next && (!box || box.isConnected)) return;
    signature = next;
    box?.remove();
    box = undefined;
    if (!rows.length || dismissed.has(keys.join())) return;
    box = document.createElement("div");
    box.dataset.pubbug = "finding";
    const shadow = box.attachShadow({ mode: "open" });
    const cardTone = toneFor(rows);
    const style = element(
      "style",
      `:host{all:initial;position:fixed;bottom:18px;right:18px;z-index:2147483646;width:min(375px,calc(100vw - 36px));color:#141413;font:14.5px/1.45 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;text-align:left}section{background:#fffefa;border:1px solid #dcdad2;border-top:3px solid ${cardTone.accent};padding:16px 19px;border-radius:12px;box-shadow:0 12px 32px rgba(10,14,24,0.16);max-height:46vh;overflow:auto}b,a{color:${cardTone.ink}}button.close{float:right;border:1px solid #dcdad2;background:#f6f5f1;color:#141413;border-radius:50%;font:18px/26px system-ui;width:28px;height:28px;cursor:pointer}button.watch-btn{border:1px solid #dcdad2;background:#f6f5f1;color:#141413;border-radius:6px;padding:4px 9px;font:600 12.5px/1.3 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;cursor:pointer}button.watch-btn[aria-pressed="true"]{background:#e5ecff;border-color:#2f5cf0;color:#294fd1}p{font:600 17px/1.28 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;letter-spacing:-0.015em;margin:8px 0;color:#141413}a{font-weight:600;text-decoration:none}a:hover{text-decoration:underline}small{display:block;color:#57564f;font-family:ui-monospace,Menlo,monospace;font-size:12px;margin-top:6px}article+article{border-top:1px solid #dcdad2;margin-top:12px;padding-top:10px}.links{display:flex;align-items:center;gap:10px 14px;flex-wrap:wrap;margin-top:10px}`,
    );
    const card = element("section", "");
    card.setAttribute("aria-label", "PubBug checks and comments");
    const close = element("button", "×");
    close.className = "close";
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
          (rows.length === 1 ? " record" : " records"),
      ),
    );
    if (dossierDoi) {
      const ask = element("a", "Ask about this paper ↗");
      ask.href = base + "/paper/" + encodeURIComponent(dossierDoi) + "?ask=1#compose-comment";
      ask.target = "_blank";
      ask.rel = "noopener noreferrer";
      ask.className = "links";
      card.append(ask);
    }
    for (const row of rows) {
      const entry = element("article", "");
      entry.append(
        element(
          "small",
          row.kind === "check" ? "Open check" : [row.id, label(row)].filter(Boolean).join(" · "),
        ),
        element("p", row.title),
        anchor(
          row,
          row.kind === "comment"
            ? "Read comment ↗"
            : row.kind === "observation"
              ? "Inspect observation ↗"
              : row.kind === "check"
                ? "Investigate open check ↗"
                : "Inspect proof ↗",
        ),
      );
      card.append(entry);
    }
    if (dossierDoi) {
      const watchKey = dossierDoi.toLowerCase();
      const footer = element("div", "");
      footer.className = "links";
      const dossier = element("a", "Open paper record ↗");
      dossier.href = base + "/paper/" + encodeURIComponent(dossierDoi);
      dossier.target = "_blank";
      dossier.rel = "noopener noreferrer";
      const watchBtn = element("button", watchedDois.has(watchKey) ? "Watching" : "Watch paper");
      watchBtn.type = "button";
      watchBtn.className = "watch-btn";
      watchBtn.setAttribute("aria-pressed", watchedDois.has(watchKey) ? "true" : "false");
      watchBtn.onclick = async () => {
        watchBtn.disabled = true;
        const result = await chrome.runtime
          .sendMessage({
            type: "watch-toggle",
            doi: dossierDoi,
            title: rows[0]?.paperTitle || pageTitle || dossierDoi,
            keys: [...new Set([...keys, ...(rows[0]?.keys || [])])],
          })
          .catch(() => null);
        if (result && Array.isArray(result.watched)) {
          watchedDois = new Set(result.watched.map((w) => (w.doi || "").toLowerCase()));
        }
        const active = watchedDois.has(watchKey);
        watchBtn.textContent = active ? "Watching" : "Watch paper";
        watchBtn.setAttribute("aria-pressed", active ? "true" : "false");
        watchBtn.disabled = false;
      };
      footer.append(dossier, watchBtn);
      card.append(footer);
    }
    shadow.append(style, card);
    document.body.append(box);
  }
  function update(rows) {
    byKey.clear();
    byTitle.clear();
    for (const row of rows) {
      for (const k of row.keys) {
        if (!byKey.has(k)) byKey.set(k, []);
        byKey.get(k).push(row);
      }
      if (row.paperTitle) {
        const tk = normTitle(row.paperTitle);
        if (tk.length >= 24) {
          if (!byTitle.has(tk)) byTitle.set(tk, []);
          byTitle.get(tk).push(row);
        }
      }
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
    if (changes.watched) {
      watchedDois = new Set((changes.watched.newValue || []).map((w) => (w.doi || "").toLowerCase()));
      const btn = box?.shadowRoot?.querySelector(".watch-btn");
      if (btn && current.keys.length) {
        const key = (current.identifier || "").toLowerCase();
        const active = watchedDois.has(key);
        btn.textContent = active ? "Watching" : "Watch paper";
        btn.setAttribute("aria-pressed", active ? "true" : "false");
      }
    }
  });
  chrome.runtime
    .sendMessage("watch-state")
    .then((state) => {
      if (state && Array.isArray(state.watched)) {
        watchedDois = new Set(state.watched.map((w) => (w.doi || "").toLowerCase()));
      }
      return null;
    })
    .catch(() => null);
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
  if (pubmed || scholar || europepmc || preprintHost)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  addEventListener("pageshow", queue);
  addEventListener("popstate", queue);
  window.navigation?.addEventListener("navigatesuccess", queue);
})();
