export type Stance = "Verify" | "Challenge" | "Unsure"
export type Positions = { observation: Stance; impact?: Stance | undefined; target: string }
export function overall<T extends Positions>(p: T): T["observation"] | "Challenge" {
  return p.impact === "Challenge" ? "Challenge" : p.observation
}
export function describe(p: Positions) {
  const observation = { Verify:"Observation reproduced", Challenge:"Observation challenged", Unsure:"Observation unclear" }
  const impact = { Verify:"Impact supported", Challenge:"Impact challenged", Unsure:"Impact unclear" }
  return observation[p.observation] + (p.impact ? " · " + impact[p.impact] : "")
}
