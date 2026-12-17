import { ComputePool } from "@/components/ComputePool";
import { JsonLd } from "@/components/JsonLd";
import { hasComputeStoreConfig, loadComputeOverviewServer } from "@/lib/compute-server";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = buildMetadata({
  title: "Donate Google Colab Compute",
  description:
    "Connect idle Google Colab GPUs and CPUs to accelerate PubBug's large-scale open-access forensic literature scans with zero Google credential sharing and quorum verification.",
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
