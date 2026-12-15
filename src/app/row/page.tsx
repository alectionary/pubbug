import { RowCheck } from "@/components/RowCheck";
export const metadata={
  title:"Check one row of a cephalopod colour study",
  description:"Compare three readings in a published workbook. Add one row to a shared check of Figure 7A without an account.",
  alternates:{canonical:"/row"}
};
export default function Page(){
  return <div className="narrow first-audit">
    <div className="meta"><a href="/weekly/williams-2019-cephalopod-pigment-ph-duplication">Figure 7A</a> / Reader checks</div>
    <h1>Which readings match?</h1>
    <p>Researchers measured how pigments absorb light at different pH levels. Help check one wavelength at a time. No account needed.</p>
    <RowCheck/>
    <p>Source · <a href="https://doi.org/10.1038/s41467-019-08891-x">Williams et al., Nature Communications (2019)</a>, Figure 7A, rows 2–52. Three columns extracted from the source data under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.</p>
    <p>Each row counts once per task. Totals show coverage, not unique people or independent reproductions. Matching values alone can’t tell us why they match.</p>
  </div>;
}
