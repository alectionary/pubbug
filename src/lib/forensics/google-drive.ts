const ID_RE = /^[A-Za-z0-9_-]{10,120}$/;
export const MAX_DRIVE_BYTES = 16 * 1024 * 1024;

export interface DriveItem {
  id: string;
  name: string;
  kind: "pdf" | "xlsx" | "csv" | "image" | "other";
  url: string;
}

export function classifyDriveName(name: string): DriveItem["kind"] {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".xlsx")) return "xlsx";
  if (lower.endsWith(".csv") || lower.endsWith(".tsv") || lower.endsWith(".txt"))
    return "csv";
  if (/\.(png|jpe?g|webp|gif|bmp)$/.test(lower)) return "image";
  return "other";
}

export function parseDriveUrl(raw: string): {
  kind: "folder" | "file" | "sheet" | "unknown";
  id: string;
} {
  const s = raw.trim();
  const folderM = s.match(
    /drive\.google\.com\/drive\/(?:(?:u\/\d+|mobile)\/)?folders\/([A-Za-z0-9_-]{10,120})/,
  );
  if (folderM?.[1]) return { kind: "folder", id: folderM[1] };
  const sheetM = s.match(
    /docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{10,120})/,
  );
  if (sheetM?.[1]) return { kind: "sheet", id: sheetM[1] };
  const fileM =
    s.match(/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{10,120})/) ||
    s.match(/drive\.google\.com\/open\?[^#]*\bid=([A-Za-z0-9_-]{10,120})/) ||
    s.match(/drive\.google\.com\/uc\?[^#]*\bid=([A-Za-z0-9_-]{10,120})/);
  if (fileM?.[1]) return { kind: "file", id: fileM[1] };
  if (ID_RE.test(s)) return { kind: "file", id: s };
  return { kind: "unknown", id: "" };
}

function decodeHtmlAttr(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\\u0026/g, "&")
    .replace(/\\u003d/g, "=")
    .trim();
}

export function extractDriveFolderEntries(html: string): DriveItem[] {
  const seen = new Set<string>();
  const items: DriveItem[] = [];

  for (const m of html.matchAll(
    /data-id="([A-Za-z0-9_-]{15,80})"[\s\S]{0,600}?data-tooltip="([^"]{2,220})"/g,
  )) {
    const id = m[1];
    const rawName = m[2];
    if (!id || !rawName) continue;
    const name = decodeHtmlAttr(rawName);
    if (seen.has(id) || !name) continue;
    seen.add(id);
    items.push({
      id,
      name,
      kind: classifyDriveName(name),
      url: `https://drive.google.com/file/d/${id}/view`,
    });
  }

  for (const m of html.matchAll(
    /id="entry-([A-Za-z0-9_-]{15,80})"[\s\S]{0,700}?class="flip-entry-title"[^>]*>([^<]{2,220})</g,
  )) {
    const id = m[1];
    const rawName = m[2];
    if (!id || !rawName) continue;
    const name = decodeHtmlAttr(rawName);
    if (seen.has(id) || !name) continue;
    seen.add(id);
    items.push({
      id,
      name,
      kind: classifyDriveName(name),
      url: `https://drive.google.com/file/d/${id}/view`,
    });
  }

  for (const m of html.matchAll(
    /\["([A-Za-z0-9_-]{20,60})"\s*,\s*\["[^"]*"\]\s*,\s*"([^"]{2,220}\.(?:pdf|xlsx|csv|tsv|png|jpe?g|webp))"/gi,
  )) {
    const id = m[1];
    const rawName = m[2];
    if (!id || !rawName) continue;
    const name = decodeHtmlAttr(rawName);
    if (seen.has(id) || !name) continue;
    seen.add(id);
    items.push({
      id,
      name,
      kind: classifyDriveName(name),
      url: `https://drive.google.com/file/d/${id}/view`,
    });
  }

  return items.slice(0, 120);
}

export async function listPublicDriveFolder(folderId: string): Promise<{
  status: number;
  kind: "folder";
  folderId: string;
  items?: DriveItem[] | undefined;
  hint?: string | undefined;
  error?: string | undefined;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const folderUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}#list`;
    const res = await fetch(folderUrl, {
      signal: controller.signal,
      headers: { "User-Agent": "PubBug/1 (+https://pubbug.org)" },
      cache: "no-store",
    });
    if (!res.ok) {
      return {
        status: 403,
        kind: "folder",
        folderId,
        error:
          "Could not read that Google Drive folder. Make sure link sharing is set to 'Anyone with the link can view', or use the Local Drive Folder picker for private folders.",
      };
    }
    const html = await res.text();
    const items = extractDriveFolderEntries(html);
    if (items.length === 0) {
      const altRes = await fetch(
        `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`,
        {
          signal: controller.signal,
          headers: { "User-Agent": "PubBug/1 (+https://pubbug.org)" },
          cache: "no-store",
        },
      );
      const altHtml = altRes.ok ? await altRes.text() : "";
      const altItems = extractDriveFolderEntries(altHtml);
      return {
        status: 200,
        kind: "folder",
        folderId,
        items: altItems,
        hint:
          altItems.length === 0
            ? "No public PDF/XLSX/CSV/image files were visible in this folder. Ensure sharing is set to Anyone with the link, or pick the synced Google Drive folder locally."
            : undefined,
      };
    }
    return { status: 200, kind: "folder", folderId, items };
  } catch (err) {
    return {
      status: 502,
      kind: "folder",
      folderId,
      error:
        err instanceof Error
          ? err.message
          : "Timed out pulling from Google Drive.",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function downloadPublicDriveFile(
  kind: "file" | "sheet",
  id: string,
): Promise<{
  status: number;
  buffer?: ArrayBuffer;
  contentType?: string;
  filename?: string;
  error?: string;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14000);
  try {
    const downloadUrl =
      kind === "sheet"
        ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(id)}/export?format=xlsx`
        : `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`;

    const res = await fetch(downloadUrl, {
      signal: controller.signal,
      headers: { "User-Agent": "PubBug/1 (+https://pubbug.org)" },
      redirect: "follow",
      cache: "no-store",
    });

    if (!res.ok) {
      return {
        status: 403,
        error:
          "Google Drive blocked download. Confirm the file is shared as 'Anyone with the link can view', or load it from your synced local Drive folder.",
      };
    }

    const contentType =
      res.headers.get("content-type") || "application/octet-stream";
    if (contentType.includes("text/html")) {
      return {
        status: 403,
        error:
          "Google Drive returned a sign-in or virus-scan warning page instead of file bytes. Share publicly or select the file from your local Google Drive folder.",
      };
    }

    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_DRIVE_BYTES) {
      return {
        status: 413,
        error:
          "File exceeds 16 MB proxy limit. Open it directly via the Local Drive Folder picker.",
      };
    }

    const disp = res.headers.get("content-disposition") || "";
    const nameMatch = disp.match(/filename\*?=(?:UTF-8'')?"?([^";\r\n]+)"?/i);
    let filename =
      kind === "sheet"
        ? `drive-${id.slice(0, 8)}.xlsx`
        : `drive-${id.slice(0, 8)}`;
    if (nameMatch?.[1]) {
      try {
        filename = decodeURIComponent(nameMatch[1]).replace(/[\r\n]/g, "").trim();
      } catch {
        filename = nameMatch[1].replace(/[\r\n]/g, "").trim();
      }
    }

    return { status: 200, buffer: buf, contentType, filename };
  } catch (err) {
    return {
      status: 502,
      error:
        err instanceof Error
          ? err.message
          : "Timed out pulling from Google Drive.",
    };
  } finally {
    clearTimeout(timer);
  }
}
