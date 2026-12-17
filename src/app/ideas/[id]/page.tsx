import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { IdeaThread } from "@/components/IdeaThread";
import { parseIdeaId } from "@/lib/ideas";
import {
  SESSION_COOKIE,
  VOTER_COOKIE,
  hasStoreConfig,
  loadIdeaDetailServer,
  voterFromCookies,
} from "@/lib/ideas-server";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id: rawId } = await params;
  const id = parseIdeaId(rawId);
  if (!id || !hasStoreConfig()) {
    return { title: "Idea" };
  }
  const detail = await loadIdeaDetailServer(id).catch(() => null);
  if (!detail) return { title: "Idea not found" };
  return {
    title: `#${detail.idea.id} · ${detail.idea.title}`,
    description: detail.idea.summary.slice(0, 160),
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: rawId } = await params;
  const id = parseIdeaId(rawId);
  if (!id) notFound();

  const jar = await cookies();
  const { token, voter } = voterFromCookies(
    jar.get(SESSION_COOKIE)?.value,
    jar.get(VOTER_COOKIE)?.value,
  );
  const detail = hasStoreConfig()
    ? await loadIdeaDetailServer(id, token, voter).catch(() => null)
    : null;
  if (!detail) notFound();

  return (
    <IdeaThread
      initialIdea={detail.idea}
      initialComments={detail.comments}
      initialIdeaVote={detail.myIdeaVote}
      initialCommentVotes={detail.myCommentVotes}
      memberHandle={detail.memberHandle}
    />
  );
}
