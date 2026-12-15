import { findCase } from "@/lib/registry";

export function Example() {
  const item = findCase("PB-003");
  if (!item) return null;
  const n = item.proof.inputs[0];
  return <section className="example" aria-label="Published calculation">
    <div className="example-top">
      <a href="/pcve/PB-003">PB-003 · Comfort scores</a>
      <span>Reported {item.proof.reported}%</span>
    </div>
    <h2>Which denominator did the authors use?</h2>
    <p>With one unweighted response per patient in a group of {n}, the two highest possible percentages are</p>
    {[n-1,n].map(value=><div key={value} className="example-row">
      <span>{value} of {n} patients</span>
      <strong>{(100*value/n).toFixed(1)}%</strong>
    </div>)}
    <p>Neither rounds to {item.proof.reported}%. A different denominator or weighting could explain the reported value.</p>
    <p><a href={item.source} target="_blank" rel="noreferrer">Read the paper ↗</a> · <a href="/pcve/PB-003#review">Review the calculation →</a></p>
  </section>;
}
