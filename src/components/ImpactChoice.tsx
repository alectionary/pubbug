import type { Stance } from "@/lib/positions"

export function ImpactChoice({target,value,change}:{target:string; value:Stance | undefined; change:(value:Stance | undefined)=>void}) {
  if (!target) return null
  return <fieldset className="impact-choice">
    <legend>What does it mean for the conclusion?</legend>
    <p>Original assessment</p>
    <blockquote>{target}</blockquote>
    <label>Does the evidence support this interpretation?
      <select value={value ?? ""} onChange={e=>change((e.target.value || undefined) as Stance | undefined)}>
        <option value="">I didn’t assess the impact</option>
        <option value="Verify">Yes, I agree</option>
        <option value="Challenge">I challenge this interpretation</option>
        <option value="Unsure">I can’t tell</option>
      </select>
    </label>
  </fieldset>
}
