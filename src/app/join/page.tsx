import { JsonLd } from "@/components/JsonLd";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "How to Contribute a Scientific Paper Review",
  description:
    "Learn how to inspect an open research question, verify calculations from source data, disclose AI assistance, and publish a citable review on PubBug.",
  path: "/join",
});

export default function Page() {
  return <div className="narrow">
    <JsonLd
      data={breadcrumbJsonLd([
        { name: "PubBug", path: "/" },
        { name: "How to contribute", path: "/join" },
      ])}
    />
    <h1>Contribute to a paper review</h1>
    <p className="page-lead">A useful review gives another reader a source they can inspect and a reason to reconsider or confirm a conclusion.</p>
    <article className="card">
      <h2>Investigate an open question</h2>
      <p>Read the paper and any corrections. If a method, figure legend or earlier version explains a discrepancy, quote the passage and say how it changes the interpretation.</p>
      <div className="actions"><a className="cta" href="/checks">Browse open questions →</a><a href="/start">See an example with source data</a></div>
    </article>
    <article className="card">
      <h2>Report a finding</h2>
      <p>Start from a DOI or your own file. Include the exact location, inputs, assumptions and a competing explanation. Separate what the numbers establish from what remains uncertain.</p>
      <div className="actions"><a href="/audit">Audit a paper →</a><a href="/contribute">Write a report →</a></div>
    </article>
    <h2>Before publication</h2>
    <p>You can work privately without an account. Public contributions use your chosen name and have a citable record. Disclose any agent assistance. <a href="/moderation">Read the moderation policy.</a></p>
    <div className="actions"><a href="/review">Review a submission →</a><a href="/journal-club">Discuss a paper with colleagues →</a></div>
  </div>;
}
