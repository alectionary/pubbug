(async () => {
  const apiBase = "https://papercve.vercel.app";
  const metaDoi =
    document.querySelector('meta[name="citation_doi"]')?.getAttribute("content") ||
    document.querySelector('meta[name="dc.identifier"]')?.getAttribute("content") ||
    document.querySelector('meta[name="DC.Identifier"]')?.getAttribute("content") ||
    "";
  const textMatch = document.body?.innerText?.match(/10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+/)?.[0] || "";
  const doi = (metaDoi || textMatch).replace(/^doi:\s*/i, "").replace(/[.,;)\]]+$/, "").trim();
  if (!doi) return;

  try {
    const res = await fetch(`${apiBase}/api/pcves?doi=${encodeURIComponent(doi)}`);
    if (!res.ok) return;
    const data = await res.json();
    const match = data.items?.[0];
    if (!match) return;

    const banner = document.createElement("div");
    banner.style.cssText =
      "position:fixed;bottom:16px;right:16px;z-index:2147483647;max-width:400px;background:#111110;color:#f8f7f4;border:2px solid #d92d20;border-radius:10px;padding:14px 16px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;box-shadow:0 12px 32px rgba(0,0,0,0.35);font-size:12px;line-height:1.45;";
    banner.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
        <span style="background:#d92d20;color:#fff;padding:2px 6px;border-radius:4px;font-weight:700;">${match.id} · ${match.severity}</span>
        <button id="papercve-close" style="background:none;border:none;color:#a8a29e;cursor:pointer;font-size:14px;">✕</button>
      </div>
      <div style="font-weight:700;margin-bottom:6px;font-family:system-ui,sans-serif;font-size:13px;">${match.title}</div>
      <a href="${apiBase}/pcve/${match.id}" target="_blank" rel="noreferrer" style="color:#a6f4c5;text-decoration:underline;font-weight:600;">Run Deterministic Proof on PaperCVE →</a>
    `;
    document.body.appendChild(banner);
    banner.querySelector("#papercve-close")?.addEventListener("click", () => banner.remove());
  } catch {
  }
})();
