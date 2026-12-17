import { Explorer } from "@/components/Explorer";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "PubBug · Check a research paper",
  absoluteTitle: true,
  description:
    "Check the numbers in a paper, read the evidence and share a finding others can reproduce.",
  path: "/",
});

export default function Page() {
  return <Explorer />;
}
