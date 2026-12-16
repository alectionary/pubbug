import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  downloadPublicDriveFile,
  listPublicDriveFolder,
  parseDriveUrl,
  type DriveItem,
} from "@/lib/forensics/google-drive";

export type { DriveItem };

export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get("url") || "";
  const mode = request.nextUrl.searchParams.get("mode") || "auto";
  const parsed = parseDriveUrl(rawUrl);

  if (parsed.kind === "unknown") {
    return NextResponse.json(
      {
        error:
          "Paste a public Google Drive folder link (drive.google.com/drive/folders/…), file link, or Google Sheets link.",
      },
      { status: 400 },
    );
  }

  if (parsed.kind === "folder" && mode !== "download") {
    const res = await listPublicDriveFolder(parsed.id);
    if (res.error) {
      return NextResponse.json({ error: res.error }, { status: res.status });
    }
    return NextResponse.json({
      kind: "folder",
      folderId: res.folderId,
      items: res.items || [],
      hint: res.hint,
    });
  }

  const download = await downloadPublicDriveFile(
    parsed.kind === "sheet" ? "sheet" : "file",
    parsed.id,
  );
  if (download.error || !download.buffer) {
    return NextResponse.json(
      { error: download.error || "Could not download file from Google Drive." },
      { status: download.status },
    );
  }

  const encodedFilename = encodeURIComponent(download.filename || "drive-file");
  return new NextResponse(download.buffer, {
    status: 200,
    headers: {
      "Content-Type": download.contentType || "application/octet-stream",
      "X-PubBug-Filename": encodedFilename,
      "X-PubBug-Filename-Encoding": "uri",
      "Cache-Control": "no-store",
    },
  });
}
