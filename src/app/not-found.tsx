export default function NotFound() {
  return (
    <div className="not-found-box">
      <h1>We couldn't find that record</h1>
      <p>
        Check the link or look up the paper by title or DOI.
      </p>
      <div className="actions">
        <a className="cta" href="/cases">
          Browse findings
        </a>
        <a className="run" href="/?papers=1">
          Find a paper
        </a>
        <a className="run" href="/checks">
          Review a finding
        </a>
      </div>
    </div>
  );
}
