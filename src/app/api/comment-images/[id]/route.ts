import type { NextRequest } from "next/server";
import { store } from "@/lib/store";

const ALLOWED_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  if (!/^[a-f0-9]{20,32}$/.test(id)) {
    return new Response("Not found", { status: 404 });
  }
  try {
    const res = await store({ op: "comment_image_get", id });
    if (!res.ok) {
      return new Response("Not found", { status: res.status === 404 ? 404 : 503 });
    }
    const row = (await res.json()) as {
      mime?: string;
      sha256?: string;
      data?: string;
    };
    if (!row.mime || !ALLOWED_MIMES.has(row.mime) || !row.data) {
      return new Response("Not found", { status: 404 });
    }
    const etag = row.sha256 ? `"${row.sha256}"` : undefined;
    if (etag && req.headers.get("if-none-match") === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: etag,
          "Cache-Control": "public, max-age=31536000, immutable",
        },
      });
    }
    const bytes = Buffer.from(row.data, "base64");
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": row.mime,
        "Content-Length": String(bytes.length),
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        ...(etag ? { ETag: etag } : {}),
      },
    });
  } catch {
    return new Response("Image unavailable", { status: 503 });
  }
}
