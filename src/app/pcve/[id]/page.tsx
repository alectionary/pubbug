import { notFound, permanentRedirect } from "next/navigation";
import { findUnifiedCase } from "@/lib/ledger";
import { community } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const data = await community().catch(() => null);
  const found = findUnifiedCase(decodeURIComponent(id), data);
  if (!found) notFound();
  permanentRedirect(found.canonicalPath);
}
