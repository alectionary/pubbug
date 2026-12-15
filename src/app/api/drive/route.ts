import { NextRequest, NextResponse } from "next/server";

const ID_RE = /^[A-Za-z0-9_-]{10,120}$/;
const MAX_BYTES = 16 * 1024 * 1024;

export interface DriveItem {
  id: string;
  name: string;
  kind: "pdf" | "xlsx" | "csv" | "image" | "other";
  url: string;
}

function classifyName(name: string): DriveItem["kind"] {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "pdf";
  if (lower.endsWith(".xlsx")) return "xlsx";
  if (lower.endsWith(".csv") || lower.endsWith(".tsv") || lower.endsWith(".txt"))
    return "csv";
  if (/\.(png|jpe?g|webp|gif|bmp)$/.test(lower)) return "image";
  return "other";
}

function parseDriveUrl(raw: string): {
  kind: "folder" | "file" | "sheet" | "unknown";
  id: string;
} {
  const s = raw.trim();
  const folderM = s.match(/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,120})/);
  if (folderM) return { kind: "folder", id: folderM[1] };
  const sheetM = s.match(/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]{10,120})/);
  if (sheetM) return { kind: "sheet", id: sheetM[1] };
  const fileM =
    s.match(/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{10,120})/) ||
    s.match(/drive\.google\.com\/open\?id=([A-Za-z0-9_-]{10,120})/) ||
    s.match(/drive\.google\.com\/uc\?[^#]*\bid=([A-Za-z0-9_-]{10,120})/);
  if (fileM) return { kind: "file", id: fileM[1] };
  if (ID_RE.test(s)) return { kind: "file", id: s };
  return { kind: "unknown", id: "" };
}

function extractFolderEntries(html: string): DriveItem[] {
  const seen = new Set<string>();
  const items: DriveItem[] = [];

  for (const m of html.matchAll(
    /data-id="([A-Za-z0-9_-]{15,80})"[\s\S]{0,600}?data-tooltip="([^"]{2,220})"/g,
  )) {
    const id = m[1];
    const name = m[2].replace(/&amp;/g, "&").replace(/&#39;/g, "'").trim();
    if (seen.has(id) || !name) continue;
    seen.add(id);
    items.push({
      id,
      name,
      kind: classifyName(name),
      url: `https://drive.google.com/file/d/${id}/view`,
    });
  }

  for (const m of html.matchAll(
    /\["([A-Za-z0-9_-]{20,60})"\s*,\s*\["[^"]*"\]\s*,\s*"([^"]{2,220}\.(?:pdf|xlsx|csv|tsv|png|jpe?g|webp))"/gi,
  )) {
    const id = m[1];
    const name = m[2].replace(/\\u0026/g, "&").trim();
    if (seen.has(id)) continue;
    seen.add(id);
    items.push({
      id,
      name,
      kind: classifyName(name),
      url: `https://drive.google.com/file/d/${id}/view`,
    });
  }

  return items.slice(0, 120);
}

export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get("url") || "";
  const mode = request.nextUrl.searchParams.get("mode") || "auto";
  const parsed = parseDriveUrl(rawUrl);

  if (parsed.kind === "unknown" || !ID_RE.test(parsed.id)) {
    return NextResponse.json(
      {
        error:
          "Paste a public Google Drive folder link (drive.google.com/drive/folders/…), file link, or Google Sheets link.",
      },
      { status: 400 },
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    if (parsed.kind === "folder" && mode !== "download") {
      const folderUrl = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(parsed.id)}#list`;
      const res = await fetch(folderUrl, {
        signal: controller.signal,
        headers: { "User-Agent": "PubBug/1 (+https://pubbug.org)" },
        cache: "no-store",
      });
      if (!res.ok) {
        return NextResponse.json(
          {
            error:
              "Could not read that Google Drive folder. Make sure link sharing is set to 'Anyone with the link can view', or use the Local Drive Folder picker for private folders.",
          },
          { status: 403 },
        );
      }
      const html = await res.text();
      const items = extractFolderEntries(html);
      if (items.length === 0) {
        const altRes = await fetch(
          `https://drive.google.com/drive/folders/${encodeURIComponent(parsed.id)}`,
          {
            signal: controller.signal,
            headers: { "User-Agent": "PubBug/1 (+https://pubbug.org)" },
            cache: "no-store",
          },
        );
        const altHtml = altRes.ok ? await altRes.text() : "";
        const altItems = extractFolderEntries(altHtml);
        return NextResponse.json({
          kind: "folder",
          folderId: parsed.id,
          items: altItems,
          hint:
            altItems.length === 0
              ? "No public PDF/XLSX/CSV/image files were visible in this folder. Ensure sharing is set to Anyone with the link, or pick the synced Google Drive folder locally."
              : undefined,
        });
      }
      return NextResponse.json({
        kind: "folder",
        folderId: parsed.id,
        items,
      });
    }

    const downloadUrl =
      parsed.kind === "sheet"
        ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(parsed.id)}/export?format=xlsx`
        : `https://drive.usercontent.google.com/download?id=${encodeURIComponent(parsed.id)}&export=download&confirm=t`;

    const res = await fetch(downloadUrl, {
      signal: controller.signal,
      headers: { "User-Agent": "PubBug/1 (+https://pubbug.org)" },
      redirect: "follow",
      cache: "no-store",
    });

    if (!res.ok) {
      return NextResponse.json(
        {
          error:
            "Google Drive blocked download. Confirm the file is shared as 'Anyone with the link can view', or load it from your synced local Drive folder.",
        },
        { status: 403 },
      );
    }

    const contentType = res.headers.get("content-type") || "application/octet-stream";
    if (contentType.includes("text/html")) {
      return NextResponse.json(
        {
          error:
            "Google Drive returned a sign-in or virus-scan warning page instead of file bytes. Share publicly or select the file from your local Google Drive folder.",
        },
        { status: 403 },
      );
    }

    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) {
      return NextResponse.json(
        { error: "File exceeds 16 MB proxy limit. Open it directly via the Local Drive Folder picker." },
        { status: 413 },
      );
    }

    const disp = res.headers.get("content-disposition") || "";
    const nameMatch = disp.match(/filename\*?=(?:UTF-8'')?"?([^";\n]+)"?/i);
    const filename = nameMatch
      ? decodeURIComponent(nameMatch[1])
      : parsed.kind === "sheet"
        ? `drive-${parsed.id.slice(0, 8)}.xlsx`
        : `drive-${parsed.id.slice(0, 8)}`;

    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "X-PubBug-Filename": filename,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Timed out pulling from Google Drive.",
      },
      { status: 502 },
    );
  } finally {
    clearTimeout(timer);
  }
}
