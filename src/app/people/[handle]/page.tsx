import { link } from "@/lib/community";
import { community } from "@/lib/store";
import { findCase } from "@/lib/registry";
import { notFound } from "next/navigation";
export default async function Page({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const p = (await community()).people.find(
    (u) => u.handle === handle.toLowerCase(),
  );
  if (!p) notFound();
  return (
    <>
      <h1>@{p.handle}</h1>
      <p>{p.points} points · PubBug contributor</p>
      {p.work.map((w) => (
        <article key={w.id}>
          <h3>
            <a href={link(w.id)}>{findCase(w.id)?.title || w.id}</a>
          </h3>
          {w.role === "report"
            ? "Discovery · +10"
            : w.role === "correct"
              ? "Correction · +8"
              : "Verification · +4"}
        </article>
      ))}
    </>
  );
}
