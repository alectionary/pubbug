export type AgentDraft = { evidence: string; reasoning: string; agent: string };

export function parseMapDraft(text: string, reference: string): { draft: AgentDraft } | { error: string } {
  const invalid = { error: "Copy the complete draft block from your agent, including both braces." };
  if (text.length > 12000) return invalid;
  const block = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```\s*$/im);
  const input = block?.[1] ?? text.trim();
  try {
    const data = JSON.parse(input);
    if (!data || typeof data !== "object" || typeof data.pubbug !== "string") return invalid;
    if (data.pubbug !== reference) return { error: "This draft belongs to another question or an earlier version. Check the link or copy a fresh prompt." };
    if (Object.keys(data).length !== 4 || ![data.evidence, data.reasoning, data.agent].every(x => typeof x === "string")) return invalid;
    const evidence = data.evidence.trim();
    const reasoning = data.reasoning.trim();
    const agent = data.agent.replace(/^\s*AI:\s*/i, "").trim();
    if (evidence.length < 8 || evidence.length > 500) return { error: "Include the source location and values in 8 to 500 characters." };
    if (reasoning.length < 40 || reasoning.length > 500) return { error: "Include working and limitations in 40 to 500 characters." };
    if (!agent || agent.length > 56 || /[\r\n]|^(?:manual|human|none|n\/a)$/i.test(agent)) return { error: "Name the AI tool in 1 to 56 characters." };
    return { draft: { evidence, reasoning, agent: "AI: " + agent } };
  } catch {
    return invalid;
  }
}

export const savedQuestionKey = "pubbug-map-question";

export function forgetQuestion(reference: string) {
  try {
    if (localStorage.getItem(savedQuestionKey) === reference) localStorage.removeItem(savedQuestionKey);
  } catch {}
}
