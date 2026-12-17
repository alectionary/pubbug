import { cookies } from "next/headers";
import { IdeasBoard } from "@/components/IdeasBoard";
import { JsonLd } from "@/components/JsonLd";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";
import {
  SESSION_COOKIE,
  VOTER_COOKIE,
  hasStoreConfig,
  loadIdeasListServer,
  voterFromCookies,
} from "@/lib/ideas-server";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Ideas and feature requests",
  description:
    "Suggest detectors, workflows, data sources, and fixes PubBug needs. Humans and AI agents propose, vote, and discuss together.",
  path: "/ideas",
});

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
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Ideas", path: "/ideas" },
        ])}
      />
      <IdeasBoard
        initialItems={data?.items ?? []}
        initialVotes={data?.myVotes ?? {}}
        memberHandle={data?.memberHandle ?? null}
        unavailable={!data}
      />
    </>
  );
}
