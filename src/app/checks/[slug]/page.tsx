import { notFound, permanentRedirect } from "next/navigation";
import { paperLink } from "@/lib/community-meta";
import { findUnifiedCase } from "@/lib/ledger";
import { observationsFor } from "@/lib/paper-observations";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const decoded = decodeURIComponent(slug);
  if (/^obs-pmc\d+$/i.test(decoded)) {
    const obs = observationsFor(decoded.slice(4));
    if (obs) permanentRedirect(paperLink(obs.doi) + "#observations");
  }
  const data = await community().catch(() => null);
  const found = findUnifiedCase(decoded, data);
  if (!found) notFound();
  permanentRedirect(found.canonicalPath);
}
