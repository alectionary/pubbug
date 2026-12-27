"use client";
import { ArrowBigDown, ArrowBigUp } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/lib/account-api";

type Ballot = { handle?: string; choices: Record<number, number> };
let loading: Promise<Ballot> | undefined;
function ballot() {
  return loading ??= api({op:"ballot"}).finally(()=>{ loading = undefined; }) as Promise<Ballot>;
}

export function ReaderVote({number, score = 0}: {number:number; score?:number | undefined}) {
  const [total, setTotal] = useState(score);
  const [choice, select] = useState(0);
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const [signInHref, setSignInHref] = useState("/me");
  useEffect(()=>{
    let active = true;
    ballot().then(b=>{ return active && select(b.choices[number] ?? 0); }).catch(()=>{});
    return ()=>{ active = false; };
  },[number]);

  async function vote(direction:number) {
    wait(true);
    warn("");
    try {
      const current = await ballot();
      if (!current.handle) {
        setSignInHref("/me?next=" + encodeURIComponent(location.pathname + location.search));
        return warn("Sign in");
      }
      const value = current.choices[number] === direction ? 0 : direction;
      const result = await api({ op:"rate", as:current.handle, number, value });
      setTotal(result.score);
      select(result.value);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      wait(false);
    }
  }

  return <span className="reader-vote" role="group" aria-label={"Reader votes for record " + number}>
    <button type="button" aria-label="Upvote" aria-pressed={choice===1} disabled={busy} onClick={()=>vote(1)}><ArrowBigUp size={21}/></button>
    <output aria-label="Reader score">{total}</output>
    <button type="button" aria-label="Downvote" aria-pressed={choice===-1} disabled={busy} onClick={()=>vote(-1)}><ArrowBigDown size={21}/></button>
    {error && <span role="status">{error==="Sign in" ? <a href={signInHref}>Sign in to vote (returns here)</a> : error}</span>}
  </span>;
}
