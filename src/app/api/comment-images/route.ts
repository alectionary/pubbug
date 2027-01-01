import { createHmac } from "node:crypto";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { store } from "@/lib/store";

const UploadSchema = z.object({
  as: z.string().trim().min(3).max(24),
  data: z.string().min(44).max(900000),
  width: z.number().int().min(16).max(4096),
  height: z.number().int().min(16).max(4096),
});

const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status = 400) =>
  NextResponse.json({ error }, { status, headers });

export async function POST(req: NextRequest) {
  const token = req.cookies.get("pubbug_session")?.value;
  if (!token) return fail("Sign in to upload an annotated figure.", 401);
  if (
    req.headers.get("origin") !==
      req.nextUrl.protocol + "//" + req.headers.get("host") ||
    req.headers.get("content-type")?.split(";")[0] !== "application/json"
  ) {
    return fail("Use the form on PubBug.", 403);
  }
  const storeKey = process.env.PUBBUG_STORE_KEY;
  if (!storeKey) return fail("Image upload is unavailable right now.", 503);

  try {
    const raw = await req.text();
    if (raw.length > 950000) return fail("Image must be 600 KB or smaller.", 413);
    const parsed = UploadSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      return fail("Provide a valid PNG, JPEG, or WebP image (up to 600 KB).");
    }
    const ip = createHmac("sha256", storeKey)
      .update(
        req.headers.get("x-real-ip") ||
          req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
          req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          "local",
      )
      .digest("hex");
    const res = await store({
      op: "comment_image_upload",
      as: parsed.data.as,
      body: {
        data: parsed.data.data,
        width: parsed.data.width,
        height: parsed.data.height,
      },
      ip,
      token,
    });
    const out = (await res.json()) as {
      id?: string;
      mime?: string;
      sha256?: string;
      width?: number;
      height?: number;
      bytes?: number;
      error?: string;
    };
    if (!res.ok || !out.id) {
      return fail(out.error || "Could not upload image.", res.status || 500);
    }
    return NextResponse.json(
      {
        id: out.id,
        url: `/api/comment-images/${out.id}`,
        mime: out.mime,
        sha256: out.sha256,
        width: out.width,
        height: out.height,
        bytes: out.bytes,
      },
      { status: 201, headers },
    );
  } catch (e) {
    return e instanceof SyntaxError
      ? fail("Invalid upload payload.")
      : fail("Unable to upload image right now.", 503);
  }
}
