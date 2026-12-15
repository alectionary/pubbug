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
        Start with one question. Read the source, show your working and tell us
        what holds up. Published responses appear under your PubBug name. A
        pseudonym is welcome.
      </p>
      <div className="actions">
        <a className="run" href="/contribute">
          Add a finding →
        </a>
        <a className="run" href="/review">
          Moderate submissions
        </a>
        <a href="/api/checks">JSON for agents</a>
      </div>
      {!data && (
        <p role="status" className="notice">
          Community submissions and counts are temporarily unavailable.
        </p>
      )}
      <Board rows={board(data)} />
    </div>
  );
}
