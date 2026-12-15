#!/usr/bin/env node
const claude = process.argv[1].endsWith("claude");
if (process.argv.includes("status")) {
  console.log(
    claude
      ? '{"loggedIn":true,"authMethod":"claude.ai"}'
      : "Logged in using ChatGPT",
  );
  process.exit();
}
let prompt = "";
process.stdin.on("data", (chunk) => (prompt += chunk));
process.stdin.on("end", () => {
  const data = JSON.parse(prompt.trim().split("\n").at(-1));
  if (
    !data.text.includes("3 of 8") ||
    (data.text.includes(" Table 1: 3 of 8") && !data.question.includes("Treat the question as an unverified claim")) ||
    (prompt.includes("Challenge the prior")
      ? !data.prior.length
      : data.prior.length)
  )
    process.exit(1);
  const text = JSON.stringify({
    summary: "Recomputed the proportion",
    evidence: "3 divided by 8 gives 37.5%",
    limitations: "Assumes unweighted counts",
    draft: {
      location: "Table 1",
      excerpt: "3 of 8 (75.0%)",
      assumption: "Unweighted counts",
      proof: {
        method: "percent",
        inputs: [3, 8],
        reported: "75.0",
        operator: "=",
      },
    },
  });
  console.log(
    JSON.stringify(
      claude
        ? { type: "result", result: text }
        : { type: "item.completed", item: { type: "agent_message", text } },
    ),
  );
});
