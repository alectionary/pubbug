import { fisher, pFromF } from "./statistics.mjs"
import { check, fingerprint } from "../0.1/check.mjs"

function requireThat(value, reason) {
  if (!value) throw new Error(reason)
}

function fields(value, names) {
  requireThat(value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === names.length && names.every(k => Object.hasOwn(value, k)), "Unexpected or missing test fields")
}

function decimal(raw) {
  const match = typeof raw === "string" && raw.length <= 96 && /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(raw)
  requireThat(match && Math.abs(Number(match[4] ?? 0)) <= 320, "Expected a finite decimal")
  const places = (match[3] ?? "").length - Number(match[4] ?? 0)
  return [BigInt(match[1] + match[2] + (match[3] ?? "")) * 10n ** BigInt(Math.max(-places, 0)), 10n ** BigInt(Math.max(places, 0))]
}
const add = ([a,b],[c,d]) => [a*d+c*b,b*d]
const sub = ([a,b],[c,d]) => [a*d-c*b,b*d]
const mul = ([a,b],[c,d]) => [a*c,b*d]
function div([a,b],[c,d]) {
  requireThat(c > 0n, "A positive denominator is required")
  return [a*d,b*c]
}
const less = (a,b) => sub(a,b)[0] < 0n
const display = ([a,b]) => {
  const value = Number.isFinite(Number(a)) && Number.isFinite(Number(b)) ? Number(a)/Number(b) :
    Number(a*10n**30n/b)/1e30
  requireThat(Number.isFinite(value), "Outside display range")
  return value
}
const zero = [0n,1n]
const two = [2n,1n]
const hundred = [100n,1n]

export function printed(recipe, source) {
  const extra = recipe?.operation === "F" ? ["places","operator"] : ["ppv","npv"].includes(recipe?.operation) ? ["places"] : []
  fields(recipe, ["operation","reported","unit",...extra])
  const { operation, reported, unit } = recipe
  requireThat(typeof reported === "string" && /^-?\d+(?:\.\d+)?$/.test(reported) && typeof unit === "string" && unit.trim(), "Supply the printed value and unit")
  const entries = source.series?.entries
  const arity = new Map([["product",2],["ratio",2],["percent",2],["oddsRatio2x2",4],["ciBound",2],["accuracyRange",3],["f1Bound",3],["frequency",1],["fisher2x2",4],["F",3],["ppv",3],["npv",3]])
  requireThat(arity.has(operation) && entries?.length === arity.get(operation), "Unknown operation or wrong input count")
  const xs = entries.map(e => e.value)
  requireThat(xs.every(x => Math.abs(x) <= Number.MAX_SAFE_INTEGER), "Use safe numeric inputs")
  const [a,b,c,d] = xs.map(v => decimal(String(v)))
  const target = decimal(reported)
  const half = [1n,2n*target[1]]
  let low, high
  if (operation === "frequency") {
    requireThat(unit === "%" && Number.isSafeInteger(xs[0]) && xs[0]>0 && !less(target,zero) && !less(hundred,target), "Use a positive whole group size and a percentage from 0 to 100")
    const [n,d] = div(mul(a,target),hundred)
    const k = n/d + (2n*(n%d) >= d ? 1n : 0n)
    low = high = div(mul([k,1n],hundred),a)
  }
  if (operation === "fisher2x2" || operation === "F") {
    requireThat(unit==="p" && !less(target,zero) && !less([1n,1n],target), "Use a p value from 0 to 1")
    if (operation === "fisher2x2") low = high = fisher(...xs)
    else {
      const [f,df1,df2]=xs
      requireThat(f>=0 && [df1,df2].every(v => Number.isInteger(v) && v>0 && v<=100000)
        && Number.isInteger(recipe.places) && recipe.places>=0 && recipe.places<=10 && ["<","="].includes(recipe.operator), "Check F, degrees of freedom, decimal places and operator")
      const radius=0.5*10**(-recipe.places)
      low=decimal(String(pFromF(f+radius,df1,df2)))
      high=decimal(String(pFromF(Math.max(0,f-radius),df1,df2)))
      requireThat(low[0]>0n && !less(high,low), "F tail outside numerical range")
      if (recipe.operator==="<") {
        const status = less(high,target) ? "compatible" : less(low,target) ? "uncertain" : "outside"
        return {status,evidence:"transcription",low:display(low),high:display(high),reported,unit}
      }
    }
  }
  if (operation === "ppv" || operation === "npv") {
    requireThat(["fraction","%"].includes(unit) && Array.isArray(recipe.places) && recipe.places.length===3
      && recipe.places.every(n=>Number.isInteger(n) && n>=0 && n<=10), "Give a scale and three input precisions")
    const max = unit==="%" ? hundred : [1n,1n]
    const range = (x,i) => {
      requireThat(!less(x,zero) && !less(max,x),"All rates must use the same scale")
      const half=[1n,2n*10n**BigInt(recipe.places[i])]
      return [less(x,half) ? zero : sub(x,half), less(max,add(x,half)) ? max : add(x,half)]
    }
    const value=(sensitivity,specificity,prevalence)=>{
      const yes=mul(sensitivity,prevalence), no=mul(specificity,sub(max,prevalence))
      const fp=mul(sub(max,specificity),sub(max,prevalence)), fn=mul(sub(max,sensitivity),prevalence)
      return operation==="ppv" ? div(mul(max,yes),add(yes,fp)) : div(mul(max,no),add(no,fn))
    }
    const [s0,s1]=range(a,0), [t0,t1]=range(b,1), [p0,p1]=range(c,2)
    low=value(s0,t0,operation==="ppv" ? p0 : p1)
    high=value(s1,t1,operation==="ppv" ? p1 : p0)
  }
  if (operation === "product") low = high = mul(a,b)
  if (operation === "ratio") low = high = div(a,b)
  if (operation === "percent" || operation === "oddsRatio2x2") {
    requireThat(xs.every(x => Number.isSafeInteger(x) && x >= 0), "Expected nonnegative counts")
    if (operation === "percent") {
      requireThat(unit === "%" && !less(b,a), "Expected count, total and %")
      low = high = div(mul(a,hundred),b)
    } else {
      requireThat(unit === "odds ratio", "Specify odds ratio")
      low = high = div(mul(a,d),mul(b,c))
    }
  }
  if (operation === "ciBound") {
    requireThat(!less(b,a), "Reversed limits")
    low = a
    high = b
  }
  if (operation === "f1Bound" || operation === "accuracyRange") {
    const ceiling = unit === "fraction" ? 1 : 100
    const places = xs[2]
    requireThat((unit === "fraction" || unit === "%") && Number.isInteger(places) && places >= 0 && places <= 12
      && xs.slice(0,2).every(x => x >= 0 && x <= ceiling), "Check the scale and decimal places")
    const step = [1n,2n*10n**BigInt(places)]
    const max = decimal(String(ceiling))
    const upper = x => less(max,add(x,step)) ? max : add(x,step)
    if (operation === "accuracyRange") {
      const lower = sub(less(a,b) ? a : b,step)
      low = less(lower,zero) ? zero : lower
      high = upper(less(a,b) ? b : a)
    } else {
      const p = upper(a), r = upper(b)
      low = zero
      high = div(mul(two,mul(p,r)),add(p,r))
    }
  }
  const outside = less(add(target,half),low) || less(high,sub(target,half))
  return {status:outside ? "outside" : "compatible", evidence:"transcription", low:display(low), high:display(high), reported, unit}
}

function columns(recipe, source) {
  fields(recipe, ["operation","sheet","start","end","pairs","scale","offset","limit"])
  const {sheet,start,end,pairs,scale,offset,limit}=recipe
  requireThat(source.sha256 && typeof sheet === "string" && sheet.trim() && Number.isInteger(start)
    && Number.isInteger(end) && start >= 1 && end >= start && end <= 1048576, "Pin the workbook, sheet and rows")
  requireThat(Array.isArray(pairs) && pairs.length && pairs.length*(end-start+1) <= 100000
    && new Set(pairs).size === pairs.length && pairs.every(pair => typeof pair === "string"
    && /^[A-Z]{1,3}\/[A-Z]{1,3}$/.test(pair) && new Set(pair.split("/")).size === 2), "Invalid column pairs")
  const m = decimal(scale), b = decimal(offset), tolerance = decimal(limit)
  requireThat(!less(tolerance,zero), "Negative tolerance")
  return cells => {
    let matched = 0, exact = 0, firstDifference = null
    const counts = pairs.map(pair => {
      const [x,y] = pair.split("/")
      let count = 0
      for (let row=start; row<=end; row++) {
        const left = cells[x+row], right = cells[y+row]
        const diff = sub(decimal(right),add(mul(decimal(left),m),b))
        if (diff[0] === 0n) exact++
        if (less(tolerance,[diff[0]<0n ? -diff[0] : diff[0],diff[1]])) {
          firstDifference ??= {pair,row,left,right}
        } else count++
      }
      matched += count
      return {pair,count}
    })
    const total = pairs.length*(end-start+1)
    return {status:matched===total ? "match" : "mismatch",evidence:"workbook",matched,exact,total,counts,firstDifference}
  }
}

export function inspect(bundle) {
  fields(bundle, ["format","record","claim","source","recipe"])
  requireThat(bundle.format === "open-result-test/0.2", "Expected an Open Result 0.2 test")
  const {record,claim,source,recipe} = bundle
  check(record)
  const target = record.claims.find(c => c.id === claim)
  const input = record.sources.find(s => s.id === source)
  requireThat(target?.kind === "calculation" && target.sources.includes(source) && input && !target.replay, "Choose one directly sourced calculation without a built-in replay")
  if (recipe?.operation === "columns") return columns(recipe,input)
  if (recipe?.operation === "drawing") {
    fields(recipe,["operation","page","left","right","points","offset","limit"])
    const {left,right,points,page,offset,limit}=recipe
    requireThat(Number.isSafeInteger(page) && page>0 && [left,right].every(list=>Array.isArray(list) && list.length
      && list.every(i=>Number.isSafeInteger(i) && i>=0)) && new Set([...left,...right]).size===left.length+right.length, "Specify unique drawing operations")
    const run=columns({operation:"columns",sheet:"drawing",pairs:["A/B"],start:1,end:points,scale:"1",offset,limit},input)
    return cells=>({...run(cells),evidence:"drawing"})
  }
  return printed(recipe,input)
}

export async function replay(bytes, workbook, extract) {
  const bundle = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes))
  const run = inspect(bundle)
  const receipt = {sha256:await fingerprint(bytes),record:bundle.record.record,claim:bundle.claim}
  if (typeof run !== "function") return {...receipt,...run}
  const source = bundle.record.sources.find(s => s.id === bundle.source)
  const blocked = reason => ({...receipt,status:"blocked",evidence:"none",reason})
  const drawing = bundle.recipe.operation === "drawing"
  if (!workbook) return blocked(drawing ? "Supply the cited PDF" : "Supply the cited workbook")
  if (await fingerprint(workbook) !== source.sha256) return blocked(drawing ? "PDF fingerprint differs" : "Workbook fingerprint differs")
  try {
    const result = run(await extract(workbook,bundle.recipe))
    return {...receipt,sourceSha256:source.sha256,...result}
  } catch (error) {
    return blocked(error instanceof Error ? error.message : "Unable to read selected cells")
  }
}
