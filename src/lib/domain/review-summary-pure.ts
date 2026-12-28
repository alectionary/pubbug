export type ReviewStanding = {
  human: number;
  automated: number;
  independent: number;
  agentReports: number;
  agentMatches: number;
};

export function reviewSummary(standing: ReviewStanding | null, match = false) {
  if (!standing) return "Review status unavailable";
  if (standing.independent) return "Independently reproduced by people";
  const report = match
    ? standing.agentMatches ? "AI-assisted match" : "Match reported"
    : standing.agentReports ? "AI-assisted report" : "";
  const review = standing.human ? "Human review recorded · No independent reproduction" : "No human review recorded";
  return report ? report + " · " + review : review;
}
