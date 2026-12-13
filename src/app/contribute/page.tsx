import { Submit } from "@/components/Submit";
import { items } from "@/lib/registry";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ example?: string }>;
}) {
  const { example } = await searchParams;
  const match = items.find((i) => i.id === example);
  return (
    <div className="narrow">
      <h1>Report a finding</h1>
      <p>
        Start with the example numbers below or{" "}
        <a href="/audit">scan a paper</a>. A valid calculation is the first
        step. Independent review comes next.
      </p>
      <Submit
        persist={!match}
        initial={
          match && {
            doi: match.doi,
            location: match.location,
            assumption: match.assumption,
            agent: "",
            excerpt: match.excerpt,
            proof: match.proof,
          }
        }
      />
    </div>
  );
}
