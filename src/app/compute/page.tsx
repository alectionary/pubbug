import { ComputePool } from "@/components/ComputePool";
import { JsonLd } from "@/components/JsonLd";
import { hasComputeStoreConfig, loadComputeOverviewServer } from "@/lib/compute-server";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Donate Google Colab compute",
  description:
    "Run open-access literature scans on idle Google Colab runtimes with zero credential sharing and 2-worker verification.",
  path: "/compute",
});

export default async function Page() {
  const overview = hasComputeStoreConfig()
    ? await loadComputeOverviewServer().catch(() => null)
    : null;

  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "PubBug", path: "/" },
          { name: "Donate Colab compute", path: "/compute" },
        ])}
      />
      <ComputePool initialOverview={overview} unavailable={!overview} />
    </>
  );
}
