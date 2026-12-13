import { link } from "@/lib/community";
import { community } from "@/lib/store";
import { findCase } from "@/lib/registry";
import { methods } from "@/lib/proof";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function Page({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const data = await community().catch(() => null);
  if (!data) {
    return (
      <div className="narrow">
        <h1>@{handle}</h1>
        <p>Community profiles are temporarily unavailable. Try again shortly.</p>
      </div>
    );
  }
  const p = data.people.find((u) => u.handle === handle.toLowerCase());
  if (!p) notFound();
  const titleFor = (id: string) => {
    const curated = findCase(id);
    if (curated) return curated.title;
    if (id.startsWith("C-")) {
      const entry = data.queue.find((q) => "C-" + q.number === id);
      if (entry)
        return (
          methods[entry.draft.proof.method as keyof typeof methods][0] +
          " · " +
          entry.draft.location
        );
    }
    return id;
  };
  return (
    <div className="narrow">
      <h1>@{p.handle}</h1>
      <p>{p.points} points · PubBug contributor</p>
      {p.work.map((w) => (
        <article key={w.id}>
          <h3>
            <a href={link(w.id)}>{titleFor(w.id)}</a>
          </h3>
          {w.role === "report"
            ? "Discovery · +10"
            : w.role === "correct"
              ? "Correction · +8"
              : "Verification · +4"}
        </article>
      ))}
    </div>
  );
}
