export function commentDraftKeys(doi:string, caseId?:string, revision?:string, record?:number, reply?:number) {
  const suffix = caseId ? "_"+caseId+"_"+(revision || "original") : record ? "_"+record : "";
  const key = "pubbug_comment_"+doi.toLowerCase()+suffix+(reply?"_reply_"+reply:"");
  return [key, ...(reply || record ? [] : ["pubbug_prefill_comment","pubbug_resubmit_comment"])] as const;
}
