import { leaderboard, type Credit } from "@/lib/community";
import { findCase } from "@/lib/registry";
import { repo } from "@/lib/proof";
import credits from "../../../../data/credits.json";
import { notFound } from "next/navigation";
export default async function Page({
  params,
}: {
  params: Promise<{ handle: string }>;
}) {
  const { handle } = await params;
  const p = leaderboard(credits as Credit[]).find(
    (u) => u.handle === handle.toLowerCase(),
  );
  if (!p) notFound();
  return (
    <>
      <h1>@{p.handle}</h1>
      <p>
        {p.points} points ·{" "}
        <a href={"https://github.com/" + p.handle}>GitHub profile</a>
      </p>
      {p.work.map((w) => (
        <article key={w.id}>
          <h3>
            <a href={"/pcve/" + w.id}>{findCase(w.id)?.title}</a>
          </h3>
          <a href={repo + "/issues/" + w.issue}>{w.role} · view contribution</a>
        </article>
      ))}
    </>
  );
}
