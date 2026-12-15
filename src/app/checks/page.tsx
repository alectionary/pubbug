import { board } from "@/lib/checks";
import { community } from "@/lib/store";
import { Board } from "@/components/Board";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Open research checks",
  description:
    "Pick a figure, table or calculation to check with the PubBug community.",
};

export default async function Page() {
  const data = await community().catch(() => null);
  return (
    <div className="narrow">
      <a className="kicker" href="/challenge">
        100-check challenge →
      </a>
      <h1>Pick a check</h1>
      <p className="page-lead">
        Choose a question, check the source and share what you find. You can use a pseudonym.
      </p>
      {!data && (
        <p role="status" className="notice">
          Community submissions and counts are temporarily unavailable.
        </p>
      )}
      <Board rows={board(data)} />
      <div className="actions">
        <a href="/contribute">Add a finding →</a>
        <a href="/review">Moderate submissions</a>
        <a href="/api/checks">JSON for agents</a>
      </div>
    </div>
  );
}
