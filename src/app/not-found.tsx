import { Compass, Search } from "lucide-react";

export default function NotFound() {
  return (
    <div className="not-found-box">
      <div className="shell-state-kicker">
        <Compass size={13} aria-hidden="true" />
        <span>404 · Not found</span>
      </div>
      <h1>Record not found</h1>
      <p>
        Check the link, or search by title, DOI, or PMID.
      </p>
      <form action="/" method="get" className="search" role="search">
        <Search size={17} aria-hidden="true" />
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
