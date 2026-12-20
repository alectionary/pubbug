import { runByokStream } from "@/lib/byok";
import { readPages } from "../notebook/check";
import type { Source } from "@/lib/author-review";

export const accepted =
  ".pdf,.docx,.txt,.md,.qmd,.rmd,.tex,.xml,.csv,.tsv,.xlsx,.r,.py,.ipynb,.bib,.ris,.json,.jl,.do,.sas,.inp,.out";
export async function read(
  file: File,
  progress: (s: string) => void,
): Promise<Source> {
  const name = file.name;
  const ext = name.slice(name.lastIndexOf(".")).toLowerCase();
  if (!accepted.split(",").includes(ext) || file.size > 30000000)
    throw Error("Choose a supported file under 30 MB.");
  let text = "",
    coverage = "Plain text";
  if (ext === ".pdf") {
    const pages = await readPages(file, progress);
    text = pages.map((p, n) => "[Page " + (n + 1) + "]\n" + p).join("\n");
    coverage =
      pages.filter(Boolean).length +
      " of " +
      pages.length +
      " pages with text. Images excluded.";
  } else if (ext === ".xlsx") {
    const { parseXlsx } = await import("@/lib/forensics/spreadsheet");
    const sheets = await parseXlsx(new Uint8Array(await file.arrayBuffer()));
    text = sheets
      .map((s) => s.name + "\n" + s.rows.map((r) => r.join("\t")).join("\n"))
      .join("\n\n");
    coverage =
      sheets.length +
      " sheets · extracted values only. Check the preview for missing cells.";
  } else if (ext === ".docx") {
    const { unzipSync } = await import("fflate");
    const bytes = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (f) =>
        f.name === "word/document.xml" && f.originalSize < 20000000,
    })["word/document.xml"];
    if (!bytes)
      throw Error("Could not read the Word document. Export as text or PDF.");
    const doc = new DOMParser().parseFromString(
      new TextDecoder().decode(bytes),
      "application/xml",
    );
    const ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    text = Array.from(doc.getElementsByTagNameNS(ns, "p"), (p) =>
      Array.from(p.getElementsByTagNameNS(ns, "t"), (t) => t.textContent).join(
        "",
      ),
    ).join("\n");
    coverage =
      "Word body text only. Check equations, tables, footnotes and tracked changes separately.";
  } else text = await file.text();
  if (!text.trim() || text.includes("\0"))
    throw Error("No readable text in " + name + ".");
  return { name, text: text.trim(), coverage };
}

const bridge = "http://127.0.0.1:3976";
const options = {
  method: "POST",
  redirect: "error",
  credentials: "omit",
  referrerPolicy: "no-referrer",
} as const;
export async function pair(code: string) {
  const res = await fetch(bridge + "/pair", {
    ...options,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json();
  if (!res.ok || !data.sessionToken || !data.codex)
    throw Error("Check the pairing code and make sure Codex is signed in.");
  return String(data.sessionToken);
}

export async function send(
  api: boolean,
  key: string,
  model: string,
  prompt: string,
  signal: AbortSignal,
) {
  if (api)
    return runByokStream(
      { provider: "openai", apiKey: key, model, persist: false },
      prompt,
      { onDelta: () => {}, onProgress: () => {} },
      signal,
    );
  const res = await fetch(bridge + "/run", {
    ...options,
    headers: { "Content-Type": "application/json", "X-PubBug-Session": key },
    body: JSON.stringify({
      id: crypto.randomUUID(),
      provider: "codex",
      prompt,
    }),
    signal,
  });
  if (!res.ok || !res.body)
    throw Error(
      "Companion refused the run. Check the connection and pair again.",
    );
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffer += value ?? "\n";
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line);
      if (event.kind === "error")
        throw Error(event.message || "Codex could not complete this reading.");
      if (event.kind === "result" && typeof event.text === "string")
        return event.text as string;
    }
    if (done) throw Error("Companion disconnected before returning a report.");
  }
}

export function approveCompanion(signal: AbortSignal) {
  return new Promise<string>((resolve, reject) => {
    const popup = window.open(bridge, "_blank", "popup,width=495,height=420");
    if (!popup) {
      reject(
        Error("The browser blocked Companion. Use the six-digit code below."),
      );
      return;
    }
    const timer = setTimeout(
      () =>
        finish(
          "Connection timed out. Start Companion or enter the code below.",
        ),
      90000,
    );
    const closed = setInterval(() => {
      if (popup.closed)
        finish("Companion closed. Enter a pairing code or reconnect.");
    }, 1200);
    function stop() {
      finish("Connection stopped.");
    }
    function finish(error: string, session?: string) {
      clearTimeout(timer);
      clearInterval(closed);
      signal.removeEventListener("abort", stop);
      window.removeEventListener("message", receive);
      if (session) resolve(session);
      else reject(Error(error));
    }
    function receive(event: MessageEvent) {
      if (
        event.origin !== bridge ||
        event.source !== popup ||
        event.data?.kind !== "connected"
      )
        return;
      if (!event.data.providers?.codex) {
        finish("Sign in to Codex first and reconnect.");
        return;
      }
      const token = event.data.sessionToken;
      if (typeof token === "string" && token.length > 0) finish("", token);
    }
    signal.addEventListener("abort", stop, { once: true });
    window.addEventListener("message", receive);
  });
}

export async function activeCompanion(token: string, signal: AbortSignal) {
  try {
    const response = await fetch(bridge + "/status", {
      ...options,
      headers: {
        "Content-Type": "application/json",
        "X-PubBug-Session": token,
      },
      body: "{}",
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    return response.ok && !!(await response.json()).codex;
  } catch {
    return false;
  }
}
