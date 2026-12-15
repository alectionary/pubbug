export default function NotFound() {
  return (
    <div className="not-found-box">
      <span className="kicker">404 · Not found</span>
      <h1>We couldn’t find that record</h1>
      <p>
        This finding, paper dossier, or page doesn’t exist yet. Search the
        index, pick an open research check, or run an automated scan on any DOI.
      </p>
      <div className="actions">
        <a className="cta" href="/">
          Browse findings
        </a>
        <a className="run" href="/audit">
          Check a paper
        </a>
        <a className="run" href="/checks">
          Open checks
        </a>
      </div>
    </div>
  );
}
