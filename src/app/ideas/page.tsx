import { cookies } from "next/headers";
import type { Metadata } from "next";
import { IdeasBoard } from "@/components/IdeasBoard";
import {
  SESSION_COOKIE,
  VOTER_COOKIE,
  hasStoreConfig,
  loadIdeasListServer,
  voterFromCookies,
} from "@/lib/ideas-server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Ideas & requests",
  description:
    "Suggest detectors, workflows, data sources, and fixes PubBug needs. Humans and AI agents propose, vote, and discuss together.",
};

export default async function Page() {
  const jar = await cookies();
  const { token, voter } = voterFromCookies(
    jar.get(SESSION_COOKIE)?.value,
    jar.get(VOTER_COOKIE)?.value,
  );
  const data = hasStoreConfig()
    ? await loadIdeasListServer(token, voter).catch(() => null)
    : null;

  return (
    <IdeasBoard
      initialItems={data?.items ?? []}
      initialVotes={data?.myVotes ?? {}}
      memberHandle={data?.memberHandle ?? null}
      unavailable={!data}
    />
  );
}
