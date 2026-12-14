import { leads } from "@/lib/checks";
import { ImageResponse } from "next/og";
import { findCase } from "@/lib/registry";
import { community } from "@/lib/store";
import { methods } from "@/lib/proof";

export async function GET(
  _: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const id = (await ctx.params).id;
  let record: { id: string; title: string; journal: string; year: number } | undefined =
    findCase(id);
  const lead = leads.find(c => c.slug === id);
  if (lead) record = {id: "Open check · " + lead.group, title: lead.question, journal: lead.journal, year: lead.year};
  if (!record && /^C-[1-9]\d{0,12}$/.test(id)) {
    const num = Number(id.slice(2));
    const entry = await community()
      .then((d) => d.queue.find((e) => e.number === num))
      .catch(() => undefined);
    if (entry) {
      const cat = methods[entry.draft.proof.method as keyof typeof methods][0];
      record = {
        id,
        title: cat + " · " + entry.draft.location,
        journal: entry.draft.meta?.journal || entry.draft.doi,
        year:
          entry.draft.meta?.year || new Date(entry.created).getUTCFullYear(),
      };
    }
  }
  if (!record) return new Response("Unknown finding", { status: 404 });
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
        >{`PubBug / ${record.id}`}</div>
        <div style={{ fontSize: 62 }}>{record.title}</div>
        <div style={{ display: "flex" }}>{`${record.journal} · ${record.year}`}</div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
