import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { IdeaThread } from "@/components/IdeaThread";
import { JsonLd } from "@/components/JsonLd";
import { parseIdeaId } from "@/lib/ideas";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";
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
    return buildMetadata({
      title: "Idea",
      description: "Community feature request and discussion on PubBug.",
      path: "/ideas",
      robots: { index: false, follow: true },
    });
  }
  const detail = await loadIdeaDetailServer(id).catch(() => null);
  if (!detail) {
    return buildMetadata({
      title: "Idea not found",
      description: "Community feature request and discussion on PubBug.",
      path: "/ideas/" + id,
      robots: { index: false, follow: true },
    });
  }
  return buildMetadata({
    title: `#${detail.idea.id} · ${detail.idea.title}`,
    description: detail.idea.summary,
    path: "/ideas/" + detail.idea.id,
    ogType: "article",
  });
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
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Ideas", path: "/ideas" },
          { name: `#${detail.idea.id}`, path: "/ideas/" + detail.idea.id },
        ])}
      />
      <IdeaThread
        initialIdea={detail.idea}
        initialComments={detail.comments}
        initialIdeaVote={detail.myIdeaVote}
        initialCommentVotes={detail.myCommentVotes}
        memberHandle={detail.memberHandle}
      />
    </>
  );
}
