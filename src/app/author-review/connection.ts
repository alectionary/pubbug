import { runByokStream, type ByokProvider } from "@/lib/byok";
import {
  CLI_PROVIDERS,
  PROVIDER_NAMES,
  type CliProvider,
} from "@/lib/studio";
import { readPages } from "../notebook/check";
import type { Source } from "@/lib/author-review";

export const accepted =
  ".pdf,.docx,.txt,.md,.qmd,.rmd,.tex,.xml,.csv,.tsv,.xlsx,.r,.py,.ipynb,.bib,.ris,.json,.jl,.do,.sas,.inp,.out";

function decodeXmlEntities(raw: string): string {
  return raw.replace(
    /&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g,
    (match, entity: string) => {
      if (entity === "amp") return "&";
      if (entity === "lt") return "<";
      if (entity === "gt") return ">";
      if (entity === "quot") return '"';
      if (entity === "apos") return "'";
      if (entity.startsWith("#x") || entity.startsWith("#X")) {
        const code = Number.parseInt(entity.slice(2), 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      if (entity.startsWith("#")) {
        const code = Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return match;
    },
  );
}

export function extractDocxXmlText(xml: string): string {
  const tokens = xml.match(/<[^>]+>|[^<]+/g) ?? [];
  const blocks: string[] = [];
  let tblDepth = 0;
  let tcDepth = 0;
  let inP = false;
  let inT = false;
  let currentParagraph = "";
  let cellParagraphs: string[] = [];
  let currentRow: string[] = [];

  for (const token of tokens) {
    if (token.startsWith("<")) {
      if (token.startsWith("<?") || token.startsWith("<!")) continue;
      const closing = token.startsWith("</");
      const selfClosing = token.endsWith("/>");
      const nameMatch = /^<\/?\s*(?:[A-Za-z0-9_-]+:)?([A-Za-z0-9_-]+)/.exec(
        token,
      );
      const local = nameMatch?.[1]?.toLowerCase() ?? "";

      if (local === "tbl") {
        if (!closing && !selfClosing) {
          tblDepth += 1;
        } else if (closing && tblDepth > 0) {
          tblDepth -= 1;
        }
        continue;
      }

      if (local === "tr" && tblDepth > 0) {
        if (!closing && !selfClosing) {
          currentRow = [];
        } else if (closing) {
          if (currentRow.some((cell) => cell.length > 0)) {
            blocks.push(currentRow.join("\t"));
          }
          currentRow = [];
        }
        continue;
      }

      if (local === "tc" && tblDepth > 0) {
        if (!closing && !selfClosing) {
          tcDepth += 1;
          if (tcDepth === 1) cellParagraphs = [];
        } else if (closing && tcDepth > 0) {
          tcDepth -= 1;
          if (tcDepth === 0) {
            currentRow.push(
              cellParagraphs
                .map((p) => p.replace(/\s+/g, " ").trim())
                .filter(Boolean)
                .join(" "),
            );
            cellParagraphs = [];
          }
        }
        continue;
      }

      if (local === "p") {
        if (!closing && !selfClosing) {
          inP = true;
          currentParagraph = "";
        } else if (closing && inP) {
          inP = false;
          inT = false;
          if (tcDepth > 0) {
            cellParagraphs.push(currentParagraph);
          } else {
            blocks.push(currentParagraph);
          }
          currentParagraph = "";
        }
        continue;
      }

      if (local === "t") {
        if (!closing && !selfClosing) {
          inT = true;
        } else if (closing) {
          inT = false;
        }
        continue;
      }

      if (local === "tab" && inP) {
        currentParagraph += tcDepth > 0 ? " " : "\t";
        continue;
      }

      if ((local === "br" || local === "cr") && inP) {
        currentParagraph += tcDepth > 0 ? " " : "\n";
        continue;
      }
    } else if (inP && inT) {
      currentParagraph += decodeXmlEntities(token);
    }
  }

  return blocks.join("\n");
}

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
    text = extractDocxXmlText(new TextDecoder().decode(bytes));
    coverage =
      "Word body text and tables extracted (tab-delimited). Check equations, footnotes and tracked changes separately.";
  } else text = await file.text();
  if (!text.trim() || text.includes("\0"))
    throw Error("No readable text in " + name + ".");
  return { name, text: text.trim(), coverage };
}

export type CompanionSession = {
  token: string;
  providers: CliProvider[];
  provider: CliProvider;
};

export type SendTarget =
  | {
      mode: "companion";
      token: string;
      provider: CliProvider;
      model?: string | undefined;
    }
  | {
      mode: "byok";
      provider: ByokProvider;
      apiKey: string;
      model: string;
      baseUrl?: string | undefined;
    };

export function readyCompanionProviders(data: unknown): CliProvider[] {
  if (!data || typeof data !== "object") return [];
  const record = data as Record<string, unknown>;
  const source =
    record.providers &&
    typeof record.providers === "object" &&
    !Array.isArray(record.providers)
      ? (record.providers as Record<string, unknown>)
      : record;
  return CLI_PROVIDERS.filter((provider) => Boolean(source[provider]));
}

export function defaultCompanionProvider(
  providers: readonly CliProvider[],
  preferred?: CliProvider,
): CliProvider | undefined {
  if (preferred && providers.includes(preferred)) return preferred;
  if (providers.includes("codex")) return "codex";
  return providers[0];
}

const bridge = "http://127.0.0.1:3976";
const options = {
  method: "POST",
  redirect: "error",
  credentials: "omit",
  referrerPolicy: "no-referrer",
} as const;

export async function pair(code: string): Promise<CompanionSession> {
  const res = await fetch(bridge + "/pair", {
    ...options,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
    signal: AbortSignal.timeout(20000),
  });
  const data = (await res.json()) as Record<string, unknown>;
  const providers = readyCompanionProviders(data);
  const provider = defaultCompanionProvider(providers);
  if (
    !res.ok ||
    typeof data.sessionToken !== "string" ||
    !data.sessionToken ||
    !provider
  ) {
    throw Error(
      "Check the pairing code and make sure at least one local agent (Codex, Claude Code, Antigravity, Gemini CLI, OpenCode, or ACP) is signed in.",
    );
  }
  return {
    token: data.sessionToken,
    providers,
    provider,
  };
}

export async function send(
  target: SendTarget,
  prompt: string,
  signal: AbortSignal,
): Promise<string> {
  if (target.mode === "byok") {
    return runByokStream(
      {
        provider: target.provider,
        apiKey: target.apiKey,
        model: target.model,
        ...(target.baseUrl ? { baseUrl: target.baseUrl } : {}),
        persist: false,
      },
      prompt,
      { onDelta: () => {}, onProgress: () => {} },
      signal,
    );
  }
  const res = await fetch(bridge + "/run", {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "X-PubBug-Session": target.token,
    },
    body: JSON.stringify({
      id: crypto.randomUUID(),
      provider: target.provider,
      ...(target.model ? { model: target.model } : {}),
      prompt,
    }),
    signal,
  });
  if (!res.ok || !res.body) {
    if (prompt.length > 240000) {
      throw Error(
        "Companion refused the run because the prompt exceeds 240,000 characters. Split the draft or use a direct API or local model.",
      );
    }
    throw Error(
      "Companion refused the run. Check the connection and pair again.",
    );
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffer += value ?? "\n";
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line) as {
        kind?: string;
        message?: string;
        text?: string;
      };
      if (event.kind === "error")
        throw Error(
          event.message ||
            PROVIDER_NAMES[target.provider] +
              " could not complete this reading.",
        );
      if (event.kind === "result" && typeof event.text === "string")
        return event.text;
    }
    if (done) throw Error("Companion disconnected before returning a report.");
  }
}

export function approveCompanion(
  signal: AbortSignal,
): Promise<CompanionSession> {
  return new Promise<CompanionSession>((resolve, reject) => {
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
    function finish(error: string, session?: CompanionSession) {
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
      const providers = readyCompanionProviders(event.data);
      const provider = defaultCompanionProvider(providers);
      if (!provider) {
        finish(
          "Sign in to a local agent (Codex, Claude Code, Antigravity, Gemini CLI, OpenCode, or ACP) first and reconnect.",
        );
        return;
      }
      const token = event.data.sessionToken;
      if (typeof token === "string" && token.length > 0) {
        finish("", { token, providers, provider });
      }
    }
    signal.addEventListener("abort", stop, { once: true });
    window.addEventListener("message", receive);
  });
}

export async function activeCompanion(
  token: string,
  signal: AbortSignal,
): Promise<CliProvider[]> {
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
    if (!response.ok) return [];
    return readyCompanionProviders(await response.json());
  } catch {
    return [];
  }
}
