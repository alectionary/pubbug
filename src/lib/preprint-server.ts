import examples from "./preprint-example.json";
import { cache } from "react";
import { notFound } from "next/navigation";
import { store } from "./store";
import type { Paper } from "./preprint";

export const readPreprint = cache(async (id:string, version?:string):Promise<Paper> => {
  if (id==="walkthrough") {
    const sample=examples.find(item=>String(item.version)===(version??String(examples.length)));
    if (!sample) notFound();
    return sample as Paper;
  }
  if (!/^(example|[a-f0-9]{20})$/.test(id) || (version !== undefined && !/^[1-9]\d{0,6}$/.test(version))) notFound();
  const response = await store({op:"preprint_get",id,number:version ? Number(version) : 0});
  if (response.status===404) notFound();
  if (!response.ok) throw Error("Preprint store unavailable");
  return response.json();
});
