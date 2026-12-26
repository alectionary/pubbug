import s from "./ScanIndexExplorer.module.css";

export function ScanHeading({ query, flagged = false }: { query: string; flagged?: boolean }) {
  const q = encodeURIComponent(query.trim());
  return (
    <header className={s.hero}>
      <h1>Scanned papers</h1>
      <nav className={s.outcomes} aria-label="Scan results">
        <a aria-current={!flagged ? "page" : undefined} href={q ? "/scans?q=" + q : "/scans"}>Passed</a>
        <a aria-current={flagged ? "page" : undefined} href={"/scans?result=flagged" + (q ? "&q=" + q : "")}>Flagged</a>
      </nav>
      <p className={s.lead}>
        {flagged
          ? "Which findings could change a result? Start with the highest priority and follow the evidence. A flag alone doesn’t settle the question."
          : "These papers passed the checks listed below each title. A paper can pass one check and raise a flag on another."}
      </p>
    </header>
  );
}
