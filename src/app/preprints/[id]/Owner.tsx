"use client";
import { useState,useEffect } from "react";
import { api } from "@/lib/account-api";
import s from "@/components/Preprint.module.css";

export function Owner({id,owner,latest}:{id:string;owner:string;latest:number}) {
  const [user,set]=useState("");
  const [error,warn]=useState("");
  useEffect(()=>{void api().then(data=>set(String(data.handle||""))).catch(()=>{});},[]);
  if (!user) return <a href={"/me?next=/preprints/"+id}>Sign in to manage your preprint</a>;
  if (user!==owner) return null;
  async function withdraw() {
    if (!window.confirm("Withdraw all versions? Public text and downloads will be replaced by a permanent withdrawal notice.")) return;
    try {
      const res=await fetch("/api/preprints",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({op:"preprint_withdraw",id,number:latest,as:user,consent:true})});
      if (!res.ok) throw Error();
      window.location.reload();
    } catch { warn("Unable to confirm withdrawal. Reload to check the latest version."); }
  }
  return <div className={s.actions}><a className={s.primary} href={"/publish?revise="+id}>Publish a revision</a><button onClick={withdraw}>Withdraw all versions</button>{error && <span role="alert">{error}</span>}</div>;
}
