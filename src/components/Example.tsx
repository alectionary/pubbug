import { findCase } from "@/lib/registry";

export function Example() {
  const item = findCase("PB-003");
  if (!item) return null;
  const n = item.proof.inputs[0];
  return <section className="example" aria-label="Published calculation">
    <div className="example-top">
      <a href="/pcve/PB-003">Example · Patient comfort</a>
      <span>Reported {item.proof.reported}%</span>
    </div>
    <h2>Can {item.proof.reported}% come from {n} patients?</h2>
    <p>If each of the {n} patients answered once and each answer counted equally, these are the two highest possible results.</p>
    {[n-1,n].map(value=><div key={value} className="example-row">
      <span>{value} of {n} patients</span>
      <strong>{(100*value/n).toFixed(1)}%</strong>
    </div>)}
    <p>Neither rounds to {item.proof.reported}%. The authors may have counted multiple responses or weighted them differently.</p>
    <p><a href={item.source} target="_blank" rel="noreferrer">Read the paper ↗</a> · <a href="/pcve/PB-003#review">Review the calculation →</a></p>
  </section>;
}
