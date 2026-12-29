import { rechecks } from "@/lib/rechecks";
import { replays } from "@/lib/domain/blacklight";
import { externalReports } from "@/lib/external-reports";

export function ReportLinks({ id }: { id: string }) {
  const result = externalReports(id);
  if (!result) return null;
  return (
    <ul>
      {result.links.map((link, i) => (
        <li key={link.url + link.detail}>
          <a href={link.url}>
            {link.source}
            {link.detail
              ? " · " + link.detail
              : " · " +
                (link.url.match(/\/finding\/(\d+)/)?.[1] ||
                  "report " + (i + 1))}
          </a>
        </li>
      ))}
    </ul>
  );
}

export function ExternalReports({ id }: { id: string }) {
  const result = externalReports(id);
  if (!result) return null;
  const { recheck, screening } = result;
  const comparison = rechecks.find((item) => item.doi === result.doi)
    ?? replays.find((item) => item.doi === result.doi);
  return (
    <section id="external-reports" className="card">
      <h2>Published reports and rechecks</h2>
      {recheck && (
        <p>
          <strong>PubBug recheck</strong> ·{" "}
          <a href={recheck.url}>{recheck.title}</a>
        </p>
      )}
      {comparison && (
        <>
          <p>{comparison.paragraphs[0]}</p>
          <details>
            <summary>How we checked the numbers</summary>
            {comparison.paragraphs.slice(1).map((text) => <p key={text}>{text}</p>)}
            {"question" in comparison && <p>{comparison.question}</p>}
          </details>
        </>
      )}
      <p>
        These links describe what others reported. Several reports may cover the
        same evidence. Check the original for replies or revisions.
      </p>
      <ReportLinks id={id} />
      {!recheck && (
        <p>We have not linked a reviewed calculation to these reports.</p>
      )}
      {screening && (screening.pairs > 0 || screening.workbooks > 0) && (
        <p>
          Our separate screen checked{" "}
          {[
            screening.workbooks
              ? screening.workbooks +
                " " +
                (screening.workbooks === 1 ? "workbook" : "workbooks") +
                " for number sequences"
              : "",
            screening.pairs
              ? screening.pairs +
                " count and percentage " +
                (screening.pairs === 1 ? "pair" : "pairs") +
                " in the article"
              : "",
          ]
            .filter(Boolean)
            .join(" and ")}
          . It does not confirm or rule out the reports.
        </p>
      )}
      <p><a href="/investigations/rechecks#rechecks">How PubBug checks these reports</a> ·{" "}
        <a href="/great-ai-audit">Great AI Audit findings</a>
      </p>
    </section>
  );
}
