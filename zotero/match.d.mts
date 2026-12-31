export function paperAliases(keys:string[],primary:string):Map<string,string>
export type ReferenceRecord = {
  id:string
  number:number
  path:string
  title:string
  doi:string
  paperTitle:string
  discussion:boolean
  status:string
  challenged:boolean
}
export function buildIndex(rows:unknown):Map<string,ReferenceRecord[]>
export function matchReferences(index:Map<string,ReferenceRecord[]>, ids:string[]):{
  label:string
  priority:number
  conflict:boolean
  checks:ReferenceRecord[]
  posts:ReferenceRecord[]
}
export function reviewText(groups:ReturnType<typeof matchReferences>[],source:string):string
