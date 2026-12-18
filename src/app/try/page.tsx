import { FirstCheck } from "@/components/FirstCheck";
import { patientQuestion } from "@/lib/domain/first-check";
import { unifiedCases } from "@/lib/ledger";
import { community } from "@/lib/store";
import { buildMetadata } from "@/lib/seo";
import { redirect } from "next/navigation";

export const metadata = buildMetadata({
  title: "How many patients is 99.7% of 52?",
  description: "Try a published result without signing in. Check the original study and see whether the methods explain the percentage.",
  path: "/try",
  ogImage: {url:"/api/og/patient-question",width:1200,height:630,alt:"How many patients is 99.7% of 52?"}
});

export default async function Page() {
  const snapshot = await community().catch(()=>null);
  const item = patientQuestion(unifiedCases(snapshot));
  if (!item) redirect("/cases/PB-003");
  return <div className="narrow">
    <FirstCheck item={item}/>
    <a href="/">Browse more findings →</a>
  </div>;
}
