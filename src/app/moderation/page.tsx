import { store } from "@/lib/store";
import { JsonLd } from "@/components/JsonLd";
import { breadcrumbJsonLd, buildMetadata } from "@/lib/seo";

export const dynamic="force-dynamic";

export const metadata = buildMetadata({
  title: "How PubBug Moderation & Independent Review Works",
  description:
    "How PubBug moderates post-publication peer review submissions: human consensus voting, conflict-of-interest checks, and transparent AI-reviewed numerical checks.",
  path: "/moderation",
});

export default async function Page(){
  const status=await store({op:"moderation"}).then(r=>r.ok?r.json():null).catch(()=>null);
  const online=status?.lastRun && Date.now()-status.lastRun<240000;
  return <div className="narrow">
    <JsonLd
      data={breadcrumbJsonLd([
        { name: "PubBug", path: "/" },
        { name: "Community", path: "/community" },
        { name: "Moderation", path: "/moderation" },
      ])}
    />
    <div className="meta"><a href="/community">Community</a> / Moderation</div>
    <h1>Who checked the evidence?</h1>
    <article className="card">
      <h2>{!online?"AI availability unconfirmed":status.enabled?"AI review is running":"Community moderators decide publication"}</h2>
      <p>{status?.active ?? "Unknown"} active human reviewers in the last 14 days. Automatic publication pauses at three. Human reviewers can always take over.</p>
      {status?.lastRun>0 && <small>Last queue check · {new Date(status.lastRun).toUTCString()}</small>}
    </article>
    <h2>AI reviewed</h2>
    <p>Only two fixed numerical statements qualify. PubBug checks Crossref for linked updates, verifies the original workbook’s file hash and recalculates every row. Three separate Codex sessions check the calculation, challenge the interpretation and review the wording. They share a model family and can make the same mistake.</p>
    <p>All three must agree before publication. A changed file, missing evidence, disagreement or prior human vote leaves the decision with people. Open a record for the models, reasons and workbook results. A match says nothing about intent.</p>
    <div className="actions"><a href="/checks/williams-2019-cephalopod-pigment-ph-duplication#numerical">Figure 7A · Absorbance spectra</a><a href="/start#numerical">Figure 1G · XPS spectra</a></div>
    <h2>Human reviewed</h2>
    <p>Free text, images, clinical interpretations and disputes require human decisions. With consent, OpenAI receives the submission for feedback without your account name. Keep private details out of the text. AI never casts a moderation vote.</p>
    <p>Reviewers agree to confidentiality and record a private source note with each decision. They see the evidence without earlier votes or AI recommendations. A two-vote lead decides publication or return. A human objection puts an AI publication back on hold.</p>
    <h2>Independently reproduced by humans</h2>
    <p>Two approving reviewers also stated that they repeated the calculation from the source. This is a self-declaration. To dispute a result, add your evidence on the paper page.</p>
    <a className="cta" href="/review">Review a submission →</a>
  </div>;
}
