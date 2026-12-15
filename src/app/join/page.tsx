import { community } from "@/lib/store";
import { founders } from "@/lib/weekly";
import { Invite } from "@/components/Invite";
export const dynamic = "force-dynamic";
export const metadata = {title:"Founding contributors"};
export default async function Page() {
  const data = await community().catch(() => null);
  const names = data && founders(data);
  return <div className="narrow first-audit">
    <span className="pill">Founding contributors</span>
    <h1>Give one paper a second look.</h1>
    <p className="page-lead">The first 25 people with a human-reviewed contribution get founding credit on their profiles. A careful explanation that resolves a concern is just as welcome as a new finding.</p>
    <div className="actions"><a className="cta" href="/weekly">Review this week’s paper →</a><a href="/start">Guide me through my first check →</a></div>
    <article className="card">
      <h2>What counts?</h2>
      <p>Give the source and exact location. Show how you checked it and explain what remains uncertain. Two independent approvals publish your contribution with a citable link, a share image and a downloadable record. A pseudonym is fine.</p>
      <a href="/checks#first=1">Find a question without a reply →</a>
    </article>
    <h2>Help the next person publish</h2>
    <p>Complete a short practice check and review someone else’s work against the original. Skip conflicts. Moderators need to be on different networks from the submitter and each other.</p>
    <div className="actions"><a className="run" href="/review">Become a moderator →</a><a href="/journal-club">Host a journal club →</a></div>
    <h2>Founding contributors {names && "· "+names.length+" of 25"}</h2>
    {names ? names.length ? names.map(name => <p key={name}><a href={"/people/"+name}>@{name}</a></p>) : <p>The first places are open. Names appear after moderation.</p> : <p>Contributor list temporarily unavailable.</p>}
    <Invite question="Can you investigate one published figure this week?" url="https://pubbug.org/join"/>
  </div>;
}
