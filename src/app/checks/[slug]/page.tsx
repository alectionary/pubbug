import { notFound, permanentRedirect } from "next/navigation";
import { findUnifiedCase } from "@/lib/ledger";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const data = await community().catch(() => null);
  const found = findUnifiedCase(decodeURIComponent(slug), data);
  if (!found) notFound();
  permanentRedirect(found.canonicalPath);
}
