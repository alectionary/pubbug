export default function NotFound() {
  return (
    <div className="not-found-box">
      <h1>We couldn&apos;t find that record</h1>
      <p>
        Check the link for a typo, or search for a paper by title, DOI, or PMID.
      </p>
      <form action="/" method="get" className="search" role="search">
        <input
          type="search"
          name="q"
          aria-label="Find a paper by title, DOI, or PMID"
          placeholder="Search by title, DOI, or PMID"
        />
        <button type="submit">Find paper</button>
      </form>
      <div className="actions">
        <a className="cta" href="/">
          Home
        </a>
        <a className="run" href="/cases">
          Browse findings
        </a>
        <a className="run" href="/scans">
          Scanned papers
        </a>
        <a className="run" href="/tools">
          Tools
        </a>
      </div>
    </div>
  );
}
