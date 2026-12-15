import { FirstAudit } from "@/components/FirstAudit";
import { feature, workbook } from "@/lib/challenge";
import { leads } from "@/lib/checks";

export const metadata = {
  title: "Your first paper audit",
  description: "Compare two columns in Figure 1G, test all 501 rows and contribute a source check to PubBug.",
  alternates: { canonical: "/start" },
};

export default function Page() {
  const check = leads.find(c => c.slug === feature)!;
  return (
    <div className="narrow first-audit">
      <div className="meta"><span className="pill">Guided audit</span><a href="/audit">Use your own paper →</a></div>
      <h1>Do these columns stay the same distance apart?</h1>
      <p className="page-lead">Check a real figure in your browser. You only need an account if you decide to share your work.</p>
      <FirstAudit doi={check.doi} location={check.location} source={workbook} />
      <p>Source data from <a href={check.source} target="_blank" rel="noreferrer">Feng et al., Nature Communications (2024) ↗</a>. Figure 1G, columns C–F, rows 2–502. Adapted under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.</p>
      <div className="actions">
        <a href={"/checks/" + feature}>See the discussion →</a>
        <a href="/checks">Choose another question →</a>
      </div>
    </div>
  );
}
