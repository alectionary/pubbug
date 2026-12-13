import { ImageResponse } from "next/og";
import { findCase } from "@/lib/registry";
export async function GET(
  _: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const c = findCase((await ctx.params).id);
  if (!c) return new Response("Unknown finding", { status: 404 });
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 75,
          width: "100%",
          height: "100%",
          background: "#122b38",
          color: "white",
          fontSize: 35,
        }}
      >
        <div
          style={{ display: "flex", color: "#80e5c4" }}
        >{`PubBug / ${c.id}`}</div>
        <div style={{ fontSize: 62 }}>{c.title}</div>
        <div style={{ display: "flex" }}>{`${c.journal} · ${c.year}`}</div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
