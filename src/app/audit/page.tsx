import { Audit } from "@/components/Audit";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const { q } = await searchParams;
  return <Audit query={typeof q === "string" ? q : ""} />;
}
