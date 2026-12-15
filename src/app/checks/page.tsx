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
      <a className="kicker" href="/start">
        Try a guided audit →
      </a>
      <h1>Open research questions</h1>
      <p className="page-lead">
        Find a paper in your field. Check the original methods, source data and corrections. An explanation that resolves a concern is as useful as evidence of an error.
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
