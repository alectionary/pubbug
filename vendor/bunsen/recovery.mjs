const clean = s => s.normalize('NFKC').replace(/[−–‑—‒]/g,'-').replace(/(\d),(?=\d{3}\b(?!\.\d))/g,'$1').replace(/\s+/g,' ').trim()
const num = String.raw`[-+]?(?:\d+(?:\.\d+)?|\.\d+)`
const q = (s, flags='i') => new RegExp(s, flags)
const uncertainty = x => 0.5 * 10 ** -((x.split('.')[1] || '').length)
const print = v => Number(v.toFixed(5)).toString()
const pValue = s => /^\s*(?:p\s*)?([<=>≤≥]?)\s*(0?\.\d+|0|1(?:\.0+)?)\s*[*†‡]*\s*$/i.exec(s)
const cells = s => s.split(/\t|\|/).map(clean)
const ci = q(`^(${num})\\s*[(\\[]\\s*(${num})\\s*(?:-|,|to)\\s*(${num})\\s*[)\\]][*†‡]*$`)
const limits = q(`^[(\\[]?\\s*(${num})\\s*(?:-|,|to)\\s*(${num})\\s*[)\\]]?[*†‡]*$`)
const probabilityHeader = /^p(?:[ -]?value)?(?:$|[†‡*])/i
const meanSd = q(`^(${num})\\s*±\\s*(${num})$`)
const pct = /^(\d+)(?:\s*\/\s*(\d+))?\s*\(\s*(\d+(?:\.\d+)?)\s*(%?)\s*\)[*†‡]*$/
const note = 'Check the source data and the exact definitions before changing the text.'

export function scaleCases(items, lo, hi, reverse = [], method='sum') {
  if (![items,lo,hi].every(Number.isSafeInteger) || items<1 || items>10000 || lo>=hi || Math.max(Math.abs(lo),Math.abs(hi))>1e6 || !['sum','mean'].includes(method)) throw Error('Use an item count from 1 to 10,000 and increasing whole-number endpoints.')
  if (!Array.isArray(reverse) || new Set(reverse).size!==reverse.length || !reverse.every(n=>Number.isInteger(n) && n>=1 && n<=items)) throw Error('List each reverse item once, numbered from 1 to the item count.')
  const factor = method==='mean' ? 1/items : 1
  const k=reverse.length
  const lower=(lo*(items-k)+hi*k)*factor
  const upper=(hi*(items-k)+lo*k)*factor
  return {min:lo*items*factor,max:hi*items*factor,allLow:lower,allHigh:upper,firstHigh:lower+(reverse.includes(1)?-1:1)*(hi-lo)*factor}
}

export function boundaryCases(left, a, right, b, whole=true) {
  if (!['<','≤'].includes(left) || !['>','≥'].includes(right) || ![a,b].every(Number.isFinite) || Math.max(Math.abs(a),Math.abs(b))>1e10) throw Error('Enter two valid boundaries.')
  const neighbors=cut=>[Math.ceil(cut)-1,Math.floor(cut),Math.ceil(cut),Math.floor(cut)+1]
  const values=whole ? [a,b].flatMap(neighbors) : [Math.min(a,b)-1,a,(a+b)/2,b,Math.max(a,b)+1]
  return [...new Set(values)].sort((x,y)=>x-y).map(value=>{
    const low=left==='<' ? value<a : value<=a
    const high=right==='>' ? value>b : value>=b
    return {value,group:low&&high?'Both groups':low?'Lower group':high?'Upper group':'Neither group',conflict:low===high}
  })
}

export function lint(source,{basic=false}={}) {
  const lines=source.replace(/\r\n?/g,'\n').split('\n')
  const rows=lines.map(clean)
  const findings=[]
  const found=new Set()
  const checks={}
  const add=(line,rule,score,title,detail,action,columns=[],related=[],kind='check')=>{
    const id=[line,rule,...columns].join(':')
    if(found.has(id))return
    found.add(id)
    findings.push({line,rule,score,title,detail,action,columns,related,kind})
  }
  const count=rule=>{checks[rule]=(checks[rule]||0)+1}
  const ratio=(n,d,r,line,j=[],scope='')=>{
    if (!d || n<0 || !Number.isSafeInteger(n) || !Number.isSafeInteger(d))return
    count('percentages')
    const actual=n*100/d
    if(Math.abs(actual-Number(r))>uncertainty(r)+1e-8){
      add(line,'percent',scope?86:99,'The percentage needs another look',`${n} ÷ ${d} × 100 = ${print(actual)}%. The text gives ${r}%.${scope}`,'Recheck the denominator and rounding. Report a different base or weighting if applicable.',j,[],scope?'question':'check')
    }
  }
  const possible=(n,value,i,j=[])=>{
    if(!Number.isSafeInteger(n)||n<0||n>1e8||+value<=0||+value>100)return
    count('possible denominators')
    const low=100*n/(+value+uncertainty(value))
    const high=100*n/(+value-uncertainty(value))
    const d=Math.max(1,n,Math.ceil(low-1e-8))
    if(d>high+1e-8){
      const neighbors=[d-1,d].filter(k=>k>=Math.max(1,n)).map(k=>`${n}/${k} = ${print(100*n/k)}%`)
      add(i,'denominator',93,'No whole denominator gives that percentage',`${n} at ${value}% is impossible for a simple count at the printed precision. ${neighbors.join(' and ')}.`,'Check the count, base and precision. Weighted, imputed or multiply rounded percentages need a separate explanation.',j,[],'question')
    }
  }
  const interval=(v,left,right,line,columns=[])=>{
    if(![v,left,right].every(x=>Number.isFinite(+x)))return
    count('intervals')
    if(+left>+right)add(line,'interval-order',97,'The interval runs backwards',`The first limit, ${left}, is above the second, ${right}.`,'Verify the order and signs against the analysis output.',columns)
    else if(+v+uncertainty(v)<+left-uncertainty(left) || +v-uncertainty(v)>+right+uncertainty(right)){
      add(line,'interval-point',91,'The estimate sits outside the interval',`${v} is outside ${left} to ${right}, allowing for rounding.`,'Verify the estimate, limits and scale. Some interval methods can exclude the point estimate.',columns,[],'question')
    }
  }
  for(const [i,s] of rows.entries()){
    if(!s)continue
    if(!basic && !/[|\t]/.test(lines[i])){
      if(!/weight|adjusted|imput/i.test(s)){
        for(const m of s.matchAll(/(?<![.\d/])\b(\d+)\s+(?:patients?|participants?|subjects?|samples?|women|men|children|cases?|events?|adults?|people|respondents?|individuals?)\s*\(\s*(\d+\.\d+)\s*%\)/gi)){
          const prefix=s.slice(Math.max(0,m.index-38),m.index)
          if(/(?:[<>≤≥=~-]|\b(?:at least|at most|over|under|less than|more than|fewer than|up to|around|approximately|about|between|from|stage|class|type|grade|level|score|group|cohort|day|week|month|year|aged?|per))\s*$/i.test(prefix))continue
          possible(+m[1],m[2],i)
        }
      }
      for(const m of s.matchAll(q(`\\b(MD|SMD|mean difference)\\s*[:=]\\s*(${num})[,; (]*95\\s*%\\s*CI[,: (]*(${num})\\s*(?:-|,|to)\\s*(${num})(?![.\\d]*\\d)`,'gi'))){
        const [,name,x,l,h]=m
        const mid=(+l+ +h)/2
        const tol=uncertainty(x)+(uncertainty(l)+uncertainty(h))/2
        if(+l<+h && Math.abs(mid+ +x)<tol+1e-8 && Math.abs(mid-x)>2*tol){
          add(i,'sign',95,'Check the sign of the reported difference',`${name} = ${x}. The midpoint of ${l} to ${h} is ${print(mid)}, consistent with the opposite sign under a symmetric interval.`,'Verify the comparison order and the original estimate. An asymmetric interval need not be centred.',[],[],'question')
        }
      }
    }
    for(const m of s.matchAll(/\b(\d+)\s*(?:\/|out of |of )\s*(\d+)\s*[(,]\s*(\d+(?:\.\d+)?)\s*%/gi)){
      if(!/[|\t]/.test(lines[i]))ratio(+m[1],+m[2],m[3],i)
    }
    for(const m of s.matchAll(/\b(\d+(?:\.\d+)?)\s*%\s*\((\d+)\s*\/\s*(\d+)\)/g))ratio(+m[2],+m[3],m[1],i)
    for(const m of s.matchAll(q(`(?:\\b(?:a?OR|HR|RR|MD|SMD|estimate|coefficient|mean difference|r)|β)\\s*(?:[=:]|of)\\s*(${num})[,; (\\[]*(?:95\\s*%\\s*)?(?:CI|confidence interval)[,: (\\[]*(${num})\\s*(?:-|,|to)\\s*(${num})(?![.\\d]*\\d)`,'gi')))interval(...m.slice(1),i)
  }
  let table=[]
  function inspectTable(){
    if(table.length<2)return
    if(!basic){
      const precisions=new Map()
      for(const {values:v,i}of table){
        for(let j=1;j<v.length;j++){
          if(/^[+-]?\s*[€$£]\s*\d{1,3}(?:,\d{3})*,\d{4,}$/.test(v[j]))add(i,'currency',96,'Check the digit grouping',`${v[j]} has more than three digits after a comma.`,'Compare with the export and check the currency, decimal separator and thousands grouping.',[j],[],'question')
          const repeated=/^[-+]?\d+\.(\d{3,5})\1$/.exec(v[j])
          if(repeated && new Set(repeated[1]).size>1){
            const key=[v.length,j,repeated[1].length].join('-')
            if(!precisions.has(key)){
              const peers=table.filter(t=>t.values.length===v.length && /^[-+]?\d+\.\d+$/.test(t.values[j]))
              precisions.set(key,peers.length>=3 && peers.filter(t=>t.values[j].split('.')[1].length!==repeated[1].length).length===1)
            }
            if(precisions.get(key)){
              add(i,'repeat',85,'A block of digits appears twice',`${v[j]} repeats ${repeated[1]} and has twice the decimal places of its peers.`,'Compare with the original output before deciding whether this is accidental.',[j],[],'question')
            }
          }
        }
      }
    }
    const header=table.slice(0,4)
    const width=table.reduce((n,r)=>Math.max(n,r.values.length),0)
    const headerEnd=header.findIndex((r,k)=>{
      if(k===0)return false
      return r.values.slice(1).some(v=>pct.test(v)||meanSd.test(v)||ci.test(v)||/\(\d+\/\d+(?:\.\d+)?\)$/.test(v)||/^[-+]?\d+(?:\.\d+)?%?$/.test(v))
    })
    const top=header.slice(0,headerEnd<0?Math.max(1,header.findLastIndex(r=>r.values.some(v=>probabilityHeader.test(v)||/CI\b|confidence interval|cases?\s*\/\s*%/i.test(v)))+1):headerEnd)
    const title=rows[table[0].i-1]||''
    const heading=top.map(r=>r.values.join(' ')).join(' ')
    const sizes=new Map()
    let pcol=-1
    for(const r of top){
      for(const [k,h] of r.values.entries()){
        const n=/\bn\s*=\s*(\d+)(?![\d.])/i.exec(h)
        if(n && +n[1]>0)sizes.set(k,+n[1])
        if(/^p(?:[ -]?value)?(?:\W|$)/i.test(h))pcol=k
      }
    }
    const ciLabel=/(?:\b|%)CI\b|confidence interval/i.test(heading+' '+title)
    const dataRows=table.slice(top.length)
    const rectangular=top.every(r=>r.values.length===width)
    const blocked=/weighted|adjusted|person.year/i.test(title+' '+heading+' '+rows.slice(table.at(-1).i+1,table.at(-1).i+4).filter(t=>t.length<400).join(' '))
    const fractionBase=/%/.test(heading) || dataRows.some(r=>/n *\(%\)|\d%\)/i.test(r.values.join(' ')))
    const totalCol=top.at(-1)?.values.findIndex(v=>/^(?:overall|total|all)\b/i.test(v))
    const labels=top.at(-1).values
    const pSet=new Set(labels.flatMap((h,j)=>probabilityHeader.test(h)?[j]:[]))
    let ref=null
    for(const {values:v,i} of dataRows){
      const perc=[]
      for(let j=1;j<v.length;j++){
        const cell=v[j],frac=pct.exec(cell),rng=ci.exec(cell)
        if(!basic){
          const same=v.length===labels.length
          if(same && pSet.has(j) && /^0(?:\.0+)?$/.test(cell)){
            add(i,'rounded-p',89,'A P value is printed as zero',`The P column shows ${cell}. A small nonzero value could round to this display.`,'Check the unrounded result. Give meaningful precision or an appropriate upper bound.',[j],top.map(t=>t.i),'question')
          }
          if(same && /(?:cases?|n|counts?)\s*\/\s*%/i.test(labels[j])){
            const pair=/\((\d+)\s*\/\s*(\d+(?:\.\d+)?)\)$/.exec(cell)
            const total=/\((\d+)\)$/.exec(v[j-1])
            if(pair && total && !blocked)ratio(+pair[1],+total[1],pair[2],i,[j],' This assumes the adjacent group count is the base.')
          }
          if(!blocked && frac && !frac[2] && !sizes.has(j) && (frac[4] || /\bn\s*\(\s*%/i.test(labels[j])) && frac[3].includes('.') && !/mean|\bSD\b/i.test(labels[j]))possible(+frac[1],frac[3],i,[j])
          if(ciLabel && /95\s*%/.test(heading) && same){
            if(rng && /\*$/.test(cell) && /\b(?:ate|atet|md|smd)\b|difference|coefficient|β/i.test(labels[j])){
              count('intervals versus stars')
              if(+rng[2]+uncertainty(rng[2])<0 && +rng[3]-uncertainty(rng[3])>0){
                add(i,'stars',88,'Does this star mark significance?',`${cell} crosses zero. A 95% interval and a two-sided 5% test of the same difference usually agree.`,'Check the signs of both limits, the star legend and the method used for inference.',[j],top.map(r=>r.i),'question')
              }
            }
            const bounds=limits.exec(cell)
            if(bounds && /CI\b|confidence interval/i.test(labels[j]) && /^(?:a?or|rr|hr|irr|pr|odds ratio|risk ratio|hazard ratio)\b/i.test(labels[j-1]) && /^\d+(?:\.\d+)?$/.test(v[j-1])){
              interval(v[j-1],bounds[1],bounds[2],i,[j-1,j])
              const k=[j+1,j-2].find(k=>pSet.has(k))
              const pv=pValue(v[k])
              if(pv && +bounds[1]+uncertainty(bounds[1])<1 && +bounds[2]-uncertainty(bounds[2])>1 && !/[>≥]/.test(pv[1]) && +pv[2]<.049){
                add(i,'ci-p',90,'Do the interval and P value agree?',`The printed interval ${cell} includes 1, but P is ${v[k]}. Check a two-sided test of the same ratio at 5%.`,'Check the P value, contrast, method, rounding and any multiplicity correction.',[k,j],top.map(r=>r.i),'question')
              }
            }
          }
        }
        if(frac && (frac[4]||fractionBase||frac[2])){
          const n=+frac[1],d=+frac[2]||sizes.get(j)
          if(frac[2])ratio(n,d,frac[3],i,[j])
          else if(!basic && d && rectangular && !blocked && v.length===width){
            const adjusted=n>d||Math.abs(n*100/d-Number(frac[3]))>Math.max(.15,uncertainty(frac[3]))
            if(adjusted)ratio(n,d,frac[3],i,[j],' This calculation assumes the column heading gives the denominator.')
            else count('percentages')
          }
          perc.push([j,n,+frac[3],frac[3]])
        }
        if(!basic && rng && ciLabel && !/iqr|interquartile|min.max|median/i.test(top.map(r=>r.values[j]).join(' ')))interval(...rng.slice(1),i,[j])
        if(!basic && rectangular && v.length===width && rng && ciLabel && /95\s*%/.test(heading) && j+1===pcol && !/multip|adjusted p|corrected p|global|overall p/i.test(heading+' '+title)){
          const pv=pValue(v[pcol])
          const label=top.map(r=>r.values[j]).join(' ')
          const reference=/\b(?:a?or|rr|hr|irr|pr|odds ratio|risk ratio|hazard ratio)\b/i.test(label)?1:/difference|coefficient|\bMD\b|β/i.test(label)?0:null
          if(pv && reference!==null && +rng[2]<=+rng[1] && +rng[3]>=+rng[1]){
            const p=+pv[2]
            const sig=!/[>≥]/.test(pv[1]) && (p<.049 || pv[1]==='<' && p===.05)
            const ns=!/[<≤]/.test(pv[1]) && p>.051
            const below=+rng[3]+uncertainty(rng[3])<reference
            const above=+rng[2]-uncertainty(rng[2])>reference
            const inside=+rng[2]+uncertainty(rng[2])<reference && +rng[3]-uncertainty(rng[3])>reference
            count('intervals versus P')
            if((ns&&(above||below)) || (sig&&inside)){
              add(i,'ci-p',80,'Do the interval and P value test the same contrast?',`The 95% interval ${inside?'includes':'excludes'} ${reference}. The adjacent P value is ${v[pcol]}. They disagree under the same two-sided test at 5%.`,'Verify that the P value is for this comparison. Global tests, adjusted values and different interval methods can disagree.',[j,pcol],top.map(r=>r.i),'question')
            }
          }
        }
        if(!basic && rectangular && v.length===width && j===pcol && /^[-+]?\d+\.\d+$/.test(cell)){
          count('probabilities')
          if(+cell<0||+cell>1)add(i,'probability',100,'This probability is outside zero to one',`The P column contains ${cell}.`,note,[j])
        }
      }
      if(basic)continue
      if(rectangular && !blocked && totalCol>0 && sizes.has(totalCol) && perc.length>=3){
        const members=perc.filter(([j])=>j!==totalCol && sizes.has(j))
        const total=perc.find(([j])=>j===totalCol)
        if(total && members.length>=2 && members.reduce((n,[j])=>n+sizes.get(j),0)===sizes.get(totalCol)){
          count('subgroups')
          const sum=members.reduce((n,[,v])=>n+v,0)
          if(sum!==total[1])add(i,'subgroup',94,'The group counts do not give the total',`${members.map(([,n])=>n).join(' + ')} = ${sum}, while the total column gives ${total[1]}.`,'Verify that the columns divide the same sample into nonoverlapping groups. Check for missing records.',[totalCol,...members.map(([j])=>j)],top.map(r=>r.i),'question')
        }
      }
      if(perc.length===2 && /\bcases?\b.*\bcontrols?\b/i.test(heading) && /\bOR\b/i.test(heading) && !blocked){
        const a=perc[0][1], b=perc[1][1]
        if(v.some(cell=>/^ref(?:\.|erence)?$/i.test(cell)))ref={a,b,i}
        else if(ref){
          const j=v.findIndex((t,k)=>k>perc[1][0] && ci.test(t))
          if(j<0||!a||!b||!ref.a||!ref.b)continue
          const or=ci.exec(v[j])[1]
          const expected=a*ref.b/(b*ref.a)
          count('comparators')
          if(Math.abs(1/expected-or)<=uncertainty(or)+1e-8 && Math.abs(expected-or)>2*uncertainty(or)){
            add(i,'comparator',95,'Check whether the odds ratio is inverted',`Using the labelled reference, (${a} × ${ref.b}) ÷ (${b} × ${ref.a}) = ${print(expected)}. Its reciprocal rounds to ${or}.`,'Verify the event, reference category and model. A different coding or adjusted model could explain this.',[j],[ref.i],'question')
          }
        }
      }
      if(pcol===3 && v.length===4 && sizes.has(1) && sizes.has(2)){
        const a=meanSd.exec(v[1]), b=meanSd.exec(v[2]), p=pValue(v[3])
        if(a&&b&&p && !p[1] && Math.min(sizes.get(1),sizes.get(2))>=12 && /\bSD\b|standard deviation/i.test(heading+' '+title+' '+rows.slice(table.at(-1).i+1,table.at(-1).i+4).join(' '))){
          const se=Math.hypot(+a[2]/Math.sqrt(sizes.get(1)),+b[2]/Math.sqrt(sizes.get(2)))
          const t=Math.abs(a[1]-b[1])/se
          count('contrasts')
          if(se>0 && ((t>4 && +p[2]>.1)||(t<.45 && +p[2]<.01)))add(i,'contrast',76,'Check which test produced this P value',`An independent comparison using the printed means and SDs gives |t| ≈ ${print(t)} with P reported as ${p[2]}.`,'Check whether these are independent groups and identify any paired, adjusted or rank-based test.',[1,2,3],top.map(r=>r.i),'question')
        }
      }
    }
  }
  for(let i=0;i<=lines.length;i++){
    if(i<lines.length && /[|\t]/.test(lines[i])){
      if(!/^[\s|:-]+$/.test(lines[i]))table.push({values:cells(lines[i].startsWith('|') && lines[i].trimEnd().endsWith('|') ? lines[i].trimEnd().slice(1,-1) : lines[i]),i})
    }else if(table.length){
      inspectTable()
      table=[]
    }
  }
  if(!basic){
    inspectSections(lines,rows,add,count)
    inspectRepeatedCounts(rows,lines,add,count)
    inspectNarrative(lines,rows,add,count)
    for(const [i,s] of rows.entries())if(!/[|\t]/.test(lines[i]))reportedTests(s,i,count,add)
  }
  const examples=[]
  if(!basic){
    const words=new Map(Object.entries({one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,twelve:12}))
    const integer=s=>words.get(s.toLowerCase())??Number(s)
    const numberWord='(?:[0-9]{1,3}|'+[...words.keys()].join('|')+')'
    const seen=new Map()
    for(const [i,s]of rows.entries()){
      if(!s || /[|\t]/.test(lines[i]))continue
      const comparisons=[...s.matchAll(/([<>≤≥]=?)\s*(-?\d+(?:\.\d+)?)(?![\d.]*\d)/g)].filter(m=>!/(?:\bp|p.value|p ?for trend|α|alpha|\bci)\s*$/i.test(s.slice(Math.max(0,m.index-16),m.index)))
      for(let pos=1;pos<comparisons.length;pos++){
        const pair=comparisons.slice(pos-1,pos+1)
        const snippet=s.slice(Math.max(0,pair[0].index-56),pair[1].index+54)
        const gap=s.slice(pair[0].index+pair[0][0].length,pair[1].index)
        if(gap.length>95 || /[.!?]\s/.test(gap) || !/group|high|low|categor|score|above|below|versus|\bvs\b|classif|younger|older/i.test(snippet))continue
        const l=pair.find(x=>/^[<≤]/.test(x[1])),r=pair.find(x=>/^[>≥]/.test(x[1]))
        if(!l||!r||+l[2]!==+r[2] || /(?:\bfrom|between)\s*$/i.test(s.slice(Math.max(0,pair[0].index-24),pair[0].index)))continue
        const left=l[1].replace('<=','≤'), right=r[1].replace('>=','≥')
        if(Math.abs(+l[2])>1e10)continue
        const cases=boundaryCases(left,+l[2],right,+r[2],false)
        const target=cases.find(t=>t.conflict)
        count('boundaries')
        examples.push({type:'boundary',line:i,label:`${left} ${l[2]} and ${right} ${r[2]}`,cases})
        if(target)add(i,'boundary',98,`At ${target.value}, the rule assigns ${target.group.toLowerCase()}`,`Try the exact cutoff. The rules ${left} ${l[2]} and ${right} ${r[2]} assign that value to ${target.group.toLowerCase()}.`,'If the two groups partition the same population, include the boundary once. Confirm against the study plan.',[],[],'question')
      }
      const items=q(`\\b(${numberWord})[ -]+items?\\b`).exec(s)
      if(items && integer(items[1])>1 && /scale|item|questionnaire|inventory/i.test(s)){
        const n=integer(items[1])
        const next=rows[i+1]||''
        const linked=/^(?:the |each |these |we |all |participants |responses |items? |scores? |total )/i.test(next) && !/\d+[ -]item/i.test(next)&& !next.includes('|')
        const window=s+(linked?' '+next.slice(0,350):'')
        const options=/(?:rated|scored|rating|response|likert|each item|point scale)[^.;]{0,80}?(?:from|between|of|:|=)\s*([0-9])\s*(?:\([^()]{0,42}\)\s*)?(?:to|and|-)\s*(\d{1,2})\b/i.exec(window)
        const totals=/(?:total|summed|sum) scores?[^.;]{0,35}?(?:from|between|of|:|=|range[ds]?|was|is)\s*(\d{1,4})\s*(?:to|and|-)\s*(\d{1,5})\b/i.exec(window)
        const linkedLines=linked ? [i+1] : []
        if(options && +options[2]>+options[1] && +options[2]<=20 && totals && !/observed|transform|standardi[sz]|weighted|prorat|subscale|rescal|averag|raw score conversion/i.test(window)){
          const [lo,hi]=[+options[1],+options[2]]
          const test=scaleCases(n,lo,hi)
          count('scales')
          examples.push({type:'scale',label:`${n} items · ${lo} to ${hi}`,line:i,...test})
          if(test.min!==+totals[1] || test.max!==+totals[2]){
            add(i,'scale',96,'The total does not fit a simple sum',`${n} items scored ${lo} to ${hi} give ${test.min} to ${test.max}. The reported range is ${totals[1]} to ${totals[2]}.`,'Confirm the endpoints, omitted items and scoring algorithm. Describe any transformation or observed range explicitly.',[],linkedLines,'question')
          }
        }
        const rev=/\bitems?\s+((?:\d{1,3}(?:,\s*|\s+and\s+|\s*,?\s*and\s+)){0,16}\d{1,3})\s+(?:were|was|are|is)\s+reverse[ -]?(?:scored|coded|keyed)/i.exec(window)
        if(rev){
          const ids=rev[1].match(/\d+/g).map(Number)
          const invalid=ids.find((v,k)=>v>n||v===0||ids.indexOf(v)!==k)
          count('reverse keys')
          if(invalid!==undefined)add(i,'key',95,'Check the reverse-scoring key',`Item ${invalid} is duplicated or outside the range 1 to ${n}.`,'Check whether these are original item IDs or positions on the short form. State the mapping.',[],linkedLines,'question')
        }
      }
      for(const m of s.matchAll(/\b(?:two[- ]sided|two[- ]tailed|one[- ]sided|one[- ]tailed)\b/gi)){
        if(!/test|value|significan/i.test(s))continue
        const side=m[0].slice(0,3).toLowerCase()
        const other=side==='one'?'two':'one'
        if(seen.has(other) && seen.get(other)!==i){
          count('tails')
          if(/\ball\b/i.test(s)||/\ball\b/i.test(rows[seen.get(other)]))add(i,'tail',84,'Which tests used which tail?',`This line says ${m[0]}. Line ${seen.get(other)+1} describes a ${other}-sided procedure.`,'Check whether the same tests are meant. Name any exceptions to the global rule and verify the corresponding P values.',[],[seen.get(other)],'question')
        }
        seen.set(side,i)
      }
      for(const m of s.matchAll(/\bp(?:[ -]?value)?\s*(?:=|of)\s*(-?\d+(?:\.\d+)?)(?![\d.]*\d|\s*(?:[%×]|e[-+]?\d))/gi)){
        if(/\b(?:statistic|significan|test|confidence|p.value|compared|\bCI\b|association|different)/i.test(s)){
          count('probabilities')
          if((+m[1]<0||+m[1]>1)&&!/[⁻^]/.test(s))add(i,'probability',98,'Check this P value',`${m[0]} falls outside zero to one.`, 'Check the decimal point, exponent and whether this number is a test statistic.')
        }
      }
      for(const m of s.matchAll(/\b(?:sensitivity|specificity|accuracy|response rate|prevalence)\s+(?:of |was |is |were |[:=] *)?(-?\d+(?:\.\d+)?)\s*%/gi)){
        count('bounded rates')
        if(+m[1]<0 || +m[1]>100)add(i,'rate',97,'Check the scale of this rate',`${m[0]} is outside 0% to 100%.`, 'Check whether this describes a relative change instead of a proportion.',[],[],'question')
      }
    }
  }
  const explicit=new Set(findings.filter(r=>r.rule==='percent' || r.rule==='denominator').map(r=>[r.line,...r.columns].join(':')))
  const unique=findings.filter(r=>r.rule!=='peer-base'||!explicit.has([r.line,...r.columns].join(':')))
  return {examples,findings:unique.sort((a,b)=>b.score-a.score||a.line-b.line),checks,lines:lines.length}
}

const numeric = q(`^${num}$`)
const estimate = q(`^(${num})\\s*\\(\\s*(${num})\\s*\\)$`)
const plainRange = q(`^\\((${num})\\s*(?:-|,|to)\\s*(${num})\\)$`)
const labelN = s => /(?:^|[^a-z])n\s*=\s*(\d+)(?![\d.])/i.exec(s)?.[1]
const percentLabel = s => /(?:\b(?:count|number|n|frequency)\s*[,(/]?\s*%|\(%\)|percent)/i.test(s)
const stripMark = s => s.replace(/\s*[*†‡]+$/,'').replace(/^([-+]) +(?=\d)/,'$1')

function studentTail(t,df) {
  const scale=Math.sqrt(df)
  const limit=Math.min(Math.PI*scale/2,12)
  const area=(lo,hi)=>{
    const step=(hi-lo)/128
    let sum=0
    for(let i=0;i<=128;i++){
      const weight=i===0||i===128?1:i%2?4:2
      sum+=weight*Math.cos((lo+i*step)/scale)**(df-1)
    }
    return sum*step/3
  }
  return area(Math.min(limit,Math.atan(Math.abs(t)/scale)*scale),limit)/area(0,limit)
}

function reportedTests(s,i,count,add) {
  if(/\badjust|bonferroni|multiplicity|false discovery|corrected p|one[- ](?:sided|tailed)|permutation/i.test(s))return
  for(const [,df,t,p]of s.matchAll(/\bt\s*\(\s*(\d{1,6}(?:\.\d+)?)\s*\)\s*=\s*([-+]?\d{0,3}\.\d{1,6})\s*[,;]\s*p\s*=\s*(0?\.\d{1,7})(?![\dEe×])/gi)){
    if(+df<2)continue
    count('t tests')
    const min=studentTail(Math.abs(+t)+uncertainty(t),+df)
    const max=studentTail(Math.max(0,Math.abs(+t)-uncertainty(t)),+df)
    if(+p+uncertainty(p)<min/2-.0001 || +p-uncertainty(p)>max+.0001){
      add(i,'student-t',95,'Check the P value beside this t statistic',`For t(${df}) = ${t}, the two-sided P value is about ${print(studentTail(+t,+df))}. The text gives ${p}.`,'Verify the degrees of freedom, rounding, tail and any adjustment against the test output.',[],[],'question')
    }
  }
}

function inspectReporting(block,caption,add,count) {
  if(block.length<2)return
  const head=block.slice(0,4)
  const start=head.findIndex(({values:v},k)=>k>0 && v.slice(1).some(x=>/^(?:[-+]?\d|[.(]?\d)/.test(x) && !/^(?:\d+\s*)?n\s*=/i.test(x) && !/^(?:95|90|99)\s*% *CI/i.test(x) && !/^(?:[12]\d\d\d|\d{1,2})\s*(?:no\.|years|months)/i.test(x)))
  const headers=head.slice(0,start<0?1:start).filter(({values:v},k)=>!k || v.slice(1).some(Boolean))
  const body=block.slice(start<0?1:start)
  const context=headers.map(r=>r.values.join(' ')).join(' ')
  const refs=headers.map(r=>r.i)
  const columns=new Map()
  const byWidth=new Map()
  for(const {values:v,i}of body){
    if(!byWidth.has(v.length)){
      const labels=v.map((_,j)=>headers.filter(r=>r.values.length===v.length).map(r=>r.values[j]).join(' ').trim())
      const last=headers.at(-1).values
      if(last.length>=4 && v.length===last.length+2 && last.every((h,j)=>j%2?probabilityHeader.test(h):/95\s*%\s*CI/.test(h))){
        for(let j=2;j<v.length;j++)labels[j]=last[j-2]
      }
      if(last.length===v.length-1 && (last.every(h=>/^(?:a?or|95% CI|estimate|SE|RR|HR)$/i.test(h)) || /^difference/i.test(last[3]) && /mean/i.test(last[1]))){
        for(let j=1;j<v.length;j++)labels[j]=last[j-1]
      }
      const shifted=headers.findLast(r=>r.values.length===v.length-1 && r.values.every(labelN))
      byWidth.set(v.length,{labels,shifted})
    }
    const {labels,shifted}=byWidth.get(v.length)
    const rowPairs=[]
    const lastHeader=headers.at(-1).values
    const numbers=v.map(stripMark)
    const rowMeans=numbers.map(x=>meanSd.exec(x))
    const rowRanges=numbers.map(x=>plainRange.exec(x))
    const rangePeers=rowRanges.filter(Boolean).length
    const means=rowMeans.filter(Boolean).length
    for(let j=1;j<v.length;j++){
      const x=numbers[j]
      if(!x || x.length>160)continue
      const label=labels[j]
      const key=v.length+':'+j
      if(!columns.has(key))columns.set(key,{label,entries:[],pairs:[]})
      const col=columns.get(key)
      const mark=estimate.exec(x),span=ci.exec(x)
      col.entries.push({i,j,x,mark,span})
      const question=(rule,score,title,detail,action)=>add(i,rule,score,title,detail,action,[j],refs,'question')
      if(v.length!==lastHeader.length && probabilityHeader.test(label) && /^0\.0{2,}$/.test(x)){
        question('rounded-p',89,'A P value is printed as zero',`The P column shows ${x}. A small nonzero value could round to this display.`,'Check the unrounded result. Give meaningful precision or an appropriate upper bound.')
      }
      const checkSource='Compare this cell with the original export. Check delimiters, signs and any missing digits.'
      if(/^\d+(?:\.\d+){4,} \d/.test(x) || /^(?:[-+.\d, ]+)\s*\(/.test(x) && /\d\.\d+\.\d|\d\.\d+,\d{3}\.\d/.test(x)){
        question('decimal',97,'Check the extra decimal separators',`Check “${x}” for a pasted label or two numbers joined together.`,checkSource)
      }else if(/^(?:[-+]?\d+(?:\.\d+)?\s*\([^)]{0,40}|[-+.\d]+%?\))$/.test(x)){
        question('truncated',96,'A table entry looks cut off',`“${x}” has an unmatched parenthesis.`,checkSource)
      }else if(/^(?:[-+]?\d{1,6} \d{1,2}(?:\.\d+)?\s*(?:±|\()|[-+.\d]+\s*±\s*\d+ \d{1,2}(?!\d))/.test(x)){
        question('split-number',90,'Check the space between these digits',`“${x}” has a space where a decimal point or separator may have been lost.`,checkSource)
      }else if(/^±\s*\d/.test(x) && means>=2){
        question('missing-point',97,'Is a mean missing?',`“${x}” starts with ±. ${means} other entries in this row have a number before it.`,checkSource)
      }else if(/\brange\b/i.test(label) && !/date|time|month|year/i.test(label) && /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)-\d{1,2}$/i.test(x)){
        question('date',91,'Did a spreadsheet turn a range into a date?',`The range column contains “${x}”.`,'Inspect the pre-import text and keep numeric ranges as text in the spreadsheet.')
      }
      const coord=/(\d+)°\s*(\d+(?:\.\d+)?)(?:′|'|ʹ)\s*([NSEW])\b/i.exec(x)
      if(coord && +coord[2]>=60)question('minutes',97,'The coordinate has at least 60 minutes',`${coord[0]} has ${coord[2]} minutes. A degree contains 60 minutes.`,'Check the original coordinate format and whether the digits denote decimal degrees.')
      if(rowMeans[j] && /^0\d{2,}$/.test(rowMeans[j][2]) && rowMeans.some(m=>m && m[2].includes('.'))){
        question('leading-zero',94,'A spread starts with a zero and has no decimal point',`“${x}” contains ${rowMeans[j][2]}, while another value in this row uses a decimal point.`,checkSource)
      }
      if(rowMeans[j] && rowMeans[j][1]===rowMeans[j][2] && /\d+\.\d{2,}/.test(rowMeans[j][1]) && +rowMeans[j][1]>=1 && means>=3){
        question('same-summary',78,'The estimate and spread repeat exactly',`Both parts of “${x}” have the same digits. This can happen by chance.`,'Check the two source columns for a copy or formula error.')
      }
      if(rangePeers>=3 && rowRanges[j] && +rowRanges[j][1]>+rowRanges[j][2] && rowRanges.filter(r=>r&& +r[1]<+r[2]).length>=rangePeers-1){
        question('reversed-range',93,'One range runs backwards',`“${x}” has the larger endpoint first, unlike its neighbours.`,'Verify both endpoints and the intended ordering.')
      }
      if(span && /median/i.test(v[0]+' '+label) && /range|iqr|quartile/i.test(v[0]+' '+label)){
        count('median ranges')
        const [,mid,a,b]=span
        if(+mid+uncertainty(mid)<+a-uncertainty(a) || +mid-uncertainty(mid)>+b+uncertainty(b)){
          question('median',96,'The median falls outside its range',`${mid} does not fit between ${a} and ${b} at the printed precision.`,'Confirm that the range and median describe the same group and units.')
        }
      }
      const f=/^(\d+(?:\.\d+)?)\s*%?\s*\(\s*(\d+)\s*\/\s*(\d+)\s*\)$/.exec(x)
      if(f && +f[3]>0 && (/%|percent/i.test(label+' '+x) || /%|percent/i.test(context) && f[1].includes('.') && +f[2]<=+f[3]) && !/weighted|adjusted/i.test(context+' '+caption)){
        count('percentages')
        const actual=100*f[2]/f[3]
        if(Math.abs(actual-f[1])>uncertainty(f[1])+1e-8){
          question('rate-fraction',98,'The fraction and rate disagree',`${f[2]} ÷ ${f[3]} × 100 = ${print(actual)}%. The table gives ${f[1]}%.`,'Check the count, base and whether this rate is a simple percentage.')
        }
      }
      const pair=pct.exec(x)
      if(pair && !pair[2] && +pair[3]<=100 && +pair[3]>0 && !/mean|median|\bSD\b/i.test(v[0]+' '+label)){
        const n=+pair[1],p=+pair[3],u=uncertainty(pair[3])
        const d=+(labelN(label)||labelN(shifted?.values[j-1]))
        const row={n,p,u,d,i,j,label:v[0],pct:!!pair[4]||percentLabel(v[0]+' '+label)}
        rowPairs.push(row)
        col.pairs.push(row)
      }
    }
    inspectRelations(v,numbers,labels,i,refs,caption,context,rowPairs,add,count)
  }
  inspectTotals(body,headers,caption,add,count)
  for(const {label,entries,pairs} of columns.values()){
    const numericPeers=entries.filter(e=>numeric.test(e.x))
    if(numericPeers.length>=3 && numericPeers.length>=.75*entries.length){
      for(const {x,i,j}of entries)if(/^[-+]?\d+ \d{1,2}$/.test(x))add(i,'split-number',90,'Check the space between these digits',`“${x}” is split into two parts in a numeric column.`,'Check the decimal separator and any missing digits against the original export.',[j],refs,'question')
    }
    const points=entries.filter(e=>e.mark || e.span)
    if(points.length>=2 && /\b(?:mean|median|or|rr|hr|ci|sd|iqr)\b/i.test(label)){
      for(const {x,i,j}of entries){
        if(!/^\([-+\d. ,]+\)$/.test(x) && !plainRange.test(x))continue
        if(plainRange.test(x) ? !points.some(e=>e.span) : !points.some(e=>e.mark))continue
        if(entries.length>points.length*2)continue
        add(i,'missing-point',93,'Is the estimate missing?',`“${x}” gives only the part in parentheses. ${points.length} entries in this column give a value before it.`,'Verify whether the point estimate was lost when the table was copied.',[j],[refs.at(-1),points[0].i],'question')
      }
    }
    inspectBases(pairs,caption,context,label,refs,add,count)
  }
}

function inspectBases(pairs,caption,context,label,refs,add,count) {
  if(!pairs.length || /weight|adjusted|imput|person.year/i.test(label))return
  const fits=(r,d)=>r.n<=d && Math.abs(100*r.n/d-r.p)<=r.u+1e-8
  const few=pairs.filter(r=>r.pct)
  const shared=pairs[0].d
  const mixed=/weight|adjusted|imput|person.year/i.test(context+' '+caption)
  const ask=(r,why,expected,peers)=>{
    count('shared denominators')
    if(Math.abs(r.p-expected)<=Math.max(1.5,r.u+1e-8))return
    add(r.i,'peer-base',84,'Check which denominator this row uses',`${why} The count ${r.n} would give ${print(expected)}%, compared with ${r.p}% here.`,'Verify the base against the analysis. Missing records, different subsets and weighting may explain the change.',[r.j],peers,'question')
  }
  if(shared && !mixed && few.length>=2){
    for(const r of few.slice(0,40)){
      if(fits(r,shared))continue
      const other=few.find(e=>e.i!==r.i && e.n+r.n===shared && Math.abs(e.p+r.p-100)<.01 && fits({...r,n:e.n},shared) && fits({...e,n:r.n},shared))
      if(other){
        add(r.i,'transposed',96,'These percentages fit the opposite counts',`${r.n} and ${other.n} add to ${shared}. ${r.p}% fits ${other.n} of ${shared}, while ${other.p}% fits ${r.n} of ${shared}.`,'Check the two row labels and percentage cells against the original output.',[r.j],[other.i,...refs],'question')
        break
      }
    }
  }
  if(shared && (few.length || percentLabel(context) || pairs.length>=4)){
    const agree=pairs.filter(r=>fits(r,shared))
    if(agree.length>=Math.max(3,pairs.length*.75) || !mixed && few.length<=4 && few.filter(r=>fits(r,shared)).length>=2){
      for(const r of pairs)if(!fits(r,shared) && (r.pct || agree.length>=3 && r.n<=shared && r.u<.5)){
        ask(r,`The heading gives n = ${shared}. ${agree.length} of ${pairs.length} entries fit this base.`,100*r.n/shared,refs)
      }
    }
  }
  if(!mixed && !shared){
    const groups=new Map()
    for(const r of few){
      const key=r.label.split(' (')[0]
      if(!groups.has(key))groups.set(key,[])
      groups.get(key).push(r)
    }
    for(const [key,g] of groups){
      if(g.length<3 || g.length>12 || g[0].label!==key || key.length<3)continue
      const first=g[0]
      const max=100*first.n/(first.p-first.u)
      const min=100*first.n/(first.p+first.u)
      if(!min || max>1.15*min)continue
      for(const r of g.slice(1))if(r.n>first.n && r.p<first.p && r.n*100/max>r.p*2 && g.some(e=>e!==r && e!==first && 100*e.n/(e.p+e.u)<=max && 100*e.n/(e.p-e.u)>=min)){
        add(r.i,'nested-count',85,'The larger count has a lower percentage',`“${key}” gives ${first.n} at ${first.p}%. This related row gives ${r.n} at ${r.p}%. Their implied denominators differ by more than a factor of two.`,'Check whether both rows refer to the same group and follow-up population.',[r.j],[first.i],'question')
      }
    }
  }
  if(mixed || few.length<5 || shared)return
  const deltas=new Map()
  for(const {n,p,u}of few){
    const from=Math.max(n,1,Math.ceil(100*n/(p+u)-1e-8))
    const until=Math.floor(100*n/(p-u)+1e-8)+1
    if(from>=until || until>1e9)continue
    deltas.set(from,(deltas.get(from)||0)+1)
    deltas.set(until,(deltas.get(until)||0)-1)
  }
  let high=0,total=0,d=0
  const ids=[...deltas.keys()].sort((a,b)=>a-b)
  for(const [k,id]of ids.entries()){
    total+=deltas.get(id)
    if(total>high){
      d=ids[k+1]===id+1?id:0
      high=total
    }else if(total===high)d=0
  }
  if(!d || high<Math.max(4,.75*few.length))return
  const agree=few.filter(r=>fits(r,d))
  if(new Set(agree.map(r=>r.n)).size<3)return
  for(const r of few)if(!fits(r,d)){
    ask(r,`A base of ${d} fits ${agree.length} of ${few.length} count and percentage pairs in this column.`,100*r.n/d,agree.slice(0,3).map(r=>r.i))
  }
}

function inspectRelations(v,x,labels,i,refs,caption,context,pairs,add,count) {
  const request=(rule,score,title,detail,action,cols)=>add(i,rule,score,title,detail,action,cols,refs,'question')
  const base=+/\(\s*(?:n\s*=\s*)?(\d+)\s*\)$/i.exec(v[0])?.[1]
  if(base && pairs.length>=3 && !/weight|imput|adjusted/i.test(context+' '+caption)){
    const fit=pairs.filter(r=>Math.abs(100*r.n/base-r.p)<=r.u+1e-8)
    if(fit.length>=2)for(const r of pairs){
      const expected=100*r.n/base
      if(r.pct && Math.abs(expected-r.p)>Math.max(.5,r.u+1e-8))request('row-base',95,'Check the percentage against the row total',`${fit.length} entries use the row base of ${base}. ${r.n} ÷ ${base} gives ${print(expected)}%, compared with ${r.p}%.`,'Check whether these outcomes have the same denominator and whether records are missing.',[r.j])
    }
  }
  for(let j=1;j<x.length;j++){
    const label=labels[j]
    const last=label.split(' ').at(-1)
    if(/^(?:t|z)(?:[ -]?(?:statistic|stat|value|score))?$/i.test(label) && /^(?:s\.?e\.?|std\.? error|standard error)$/i.test(labels[j-1]) && /coefficient|estimate|slope|^b$|^β$/i.test(labels[j-2])){
      const [b,se,t]=x.slice(j-2,j+1)
      if(![b,se,t].every(r=>numeric.test(r)) || +se<=0)continue
      count('coefficient tests')
      const diff=Math.abs(b-t*se)
      const tol=uncertainty(b)+Math.abs(t)*uncertainty(se)+(+se+uncertainty(se))*uncertainty(t)
      if(diff>tol+1e-8)request('coefficient-test',96,'The coefficient and test statistic disagree',`${b} ÷ ${se} gives ${print(b/se)}. The reported statistic is ${t}, beyond the difference rounding could explain.`,'Check the sign, standard error and null value. This assumes a signed test against zero for the same coefficient.',[j-2,j-1,j])
    }
    if(/^log/i.test(last) && last.slice(3).trim().toLowerCase()===labels[j-1].split(' ').at(-1).toLowerCase() && labels[j-1] && numeric.test(x[j-1]) && numeric.test(x[j]) && +x[j-1]>0){
      const a=+x[j-1],b=+x[j]
      const fits=fn=>fn(a+uncertainty(x[j-1]))>=b-uncertainty(x[j]) && fn(Math.max(0,a-uncertainty(x[j-1])))<=b+uncertainty(x[j])
      count('log transforms')
      if(![Math.log,Math.log10,Math.log2].some(fits) && Math.abs(Math.log10(a)-b)>.01){
        request('log-transform',88,'Check the log transformation',`${x[j-1]} gives ${print(Math.log10(a))} on a base-10 scale and ${print(Math.log(a))} on a natural log scale. The table gives ${x[j]}.`,'Verify the base, units and operation order. A mean of logs can differ from the log of a mean.',[j-1,j])
      }
    }
    if(/^range\b/i.test(label) && limits.test(x[j])){
      const m=labels.findIndex(l=>/^(?:mean|median)\b/i.test(l))
      if(m>0 && numeric.test(x[m]) && labels.filter(l=>/^(?:mean|median)\b/i.test(l)).length===1){
        const [,lo,hi]=limits.exec(x[j])
        count('ranges')
        if(+lo<=+hi && (+x[m]+uncertainty(x[m])<+lo-uncertainty(lo)||+x[m]-uncertainty(x[m])>+hi+uncertainty(hi))){
          request('range-column',96,'The summary falls outside the range',`${x[m]} cannot lie between ${lo} and ${hi}, allowing for rounding.`,'Confirm the statistic, population and units for the two columns.',[m,j])
        }
      }
    }
    if(/^95\s*%\s*CI$/i.test(label) && limits.test(x[j])){
      const [,lo,hi]=limits.exec(x[j].replace(/- /g,'-'))
      if(/^(?:a?or|rr|hr)$/i.test(labels[j-1]) && numeric.test(x[j-1]) && (+x[j-1]+uncertainty(x[j-1])<+lo-uncertainty(lo)||+x[j-1]-uncertainty(x[j-1])>+hi+uncertainty(hi))){
        request('ratio-range',94,'A ratio falls outside its interval',`${x[j-1]} is outside ${lo} to ${hi}.`,'Check the scale and the printed digits. Some methods can give intervals excluding their estimates.',[j-1,j])
      }
      if(/^SE$/i.test(labels[j-1]) && /^estimate$/i.test(labels[j-2]) && numeric.test(x[j-1]) && numeric.test(x[j-2]) && +x[j-1]>0){
        const radius=1.96*x[j-1]
        const diff=Math.max(Math.abs(x[j-2]-lo-radius),Math.abs(hi-x[j-2]-radius))
        count('interval widths')
        if(diff>radius*2+uncertainty(lo)+uncertainty(hi)+uncertainty(x[j-2])+2*uncertainty(x[j-1])){
          request('interval-width',88,'Check the interval against the standard error',`An estimate of ${x[j-2]} with SE ${x[j-1]} gives a normal 95% interval of about ${print(+x[j-2]-radius)} to ${print(+x[j-2]+radius)}. The table gives ${lo} to ${hi}.`,'Check the scale and signs. Other interval methods or very few degrees of freedom can give different limits.',[j-2,j-1,j])
        }
      }
    }
    if(/mean\s*\(SE\)/i.test(context) && /p[- ]?value/i.test(context) && j>=4 && /^(?:0?\.\d+)$/.test(x[j]) && +x[j]>.1 && /^\d+$/.test(x[j-2]) && /^\d+$/.test(x[j-4])){
      const a=estimate.exec(x[j-3]),b=estimate.exec(x[j-1])
      if(a && b && +a[2]>0 && +b[2]>0 && Math.abs(a[1]-b[1])>8*(+a[2]+ +b[2])){
        request('se-difference',90,'The means are far apart for this P value',`The means ${a[1]} and ${b[1]} are ${print(Math.abs(a[1]-b[1]))} apart, over eight times the sum of their reported standard errors. The adjacent value is ${x[j]}.`,'Check that the last value is the P value for this contrast. Verify units, sample and model.',[j-3,j-1,j])
      }
    }
    if(/^difference/i.test(label) && /mean/i.test(labels[j-1]) && /mean/i.test(labels[j-2]) && !/adjusted|relative|percent/i.test(label)){
      const a=estimate.exec(x[j-2]),b=estimate.exec(x[j-1]),diff=ci.exec(x[j])
      if(a && b && diff && Math.abs(a[1]-b[1])>4*Math.max(Math.abs(+a[2]),Math.abs(+b[2]),Math.abs(+diff[1])) && +a[2]>0 && +b[2]>0){
        request('mean-difference',90,'Check the size of this difference',`The means ${a[1]} and ${b[1]} are ${print(Math.abs(a[1]-b[1]))} apart. The reported difference is ${diff[1]}.`,'Verify the means and analysis population. Paired subsets and model estimates may differ from a simple subtraction.',[j-2,j-1,j])
      }
    }
    if(/^crossover$/i.test(label) && /^full out$/i.test(labels[j-1]) && /^full in$/i.test(labels[j+1]) && x.slice(j-1,j+2).every(t=>numeric.test(t))){
      const [a,b,c]=x.slice(j-1,j+2).map(Number)
      if(b<Math.min(a,c)||b>Math.max(a,c))request('crossover',90,'The crossover falls outside the calibration anchors',`${b} lies outside the interval from ${a} to ${c}.`,'Check the decimal separator and anchor order.',[j])
    }
  }
}

function inspectSections(lines,rows,add,count){
  let group=[],caption='',section=false
  const finish=()=>{
    inspectReporting(group,caption,add,count)
    group=[]
    section=false
  }
  for(const [i,s]of lines.entries()){
    if(/[|\t]/.test(s)){
      if(!group.length)caption=rows[i-1]||''
      if(!/^[\s|:-]+$/.test(s)){
        group.push({i,values:cells(s.startsWith('|') && s.trimEnd().endsWith('|') ? s.trimEnd().slice(1,-1) : s)})
        section=false
      }
    }else if(group.length && !section && /^table\s+\w+/i.test(caption) && rows[i] && s.length<=160 && !/^table\s+\w+/i.test(rows[i]) && /[|\t]/.test(lines[i+1]||'')){
      section=true
    }else if(group.length)finish()
  }
  if(group.length)finish()
}

function inspectTotals(body,headers,caption,add,count) {
  const {values:h,i:ref}=headers.at(-1)
  if(h.length<3 || h.length>24)return
  inspectProducts(body,h,ref,add,count)
  const whole=h.findIndex(t=>/^(?:overall|total|all)(?: n| number| count)?(?:\b|$)/i.test(t))
  const end=h.findIndex((t,k)=>k>0 && /^(?:p\b|p[-‐ ]?value|rmsd|se\b|test\b|χ|a?or\b|hr\b|rr\b)/i.test(t))
  const size=end<0?h.length:end
  const ids=h.map((_,j)=>j).slice(1,size)
  const rows=body.filter(r=>r.values.length>=size && r.values.length<=h.length)
  if(ids.length>=3 && whole>0 && whole<size){
    const ints=rows.filter(r=>ids.every(j=>/^\d{1,9}$/.test(r.values[j])))
    const components=ids.filter(j=>j!==whole)
    const sum=r=>components.reduce((s,j)=>s+Number(r.values[j]),0)
    const support=ints.filter(r=>sum(r)===Number(r.values[whole]) && sum(r)>0)
    if(support.length>=Math.max(3,ints.length*.7)){
      for(const r of ints){
        count('row totals')
        if(sum(r)!==Number(r.values[whole])){
          add(r.i,'row-sum',94,'These counts do not add up to the total',`${components.map(j=>r.values[j]).join(' + ')} = ${sum(r)}, while the total is ${r.values[whole]}. ${support.length} other rows add up.`,'Check whether the categories overlap or omit some observations.',ids,[ref,support[0].i],'question')
        }
      }
    }
  }
  if(ids.length>=3 && whole<0 && /%|percentage|proportion|probabilit/i.test(caption+' '+h.join(' '))){
    const parts=rows.filter(r=>ids.every(j=>/^\d+(?:\.\d+)?%?$/.test(r.values[j])))
    const sums=parts.map(r=>{
      const values=ids.map(j=>r.values[j].replace('%',''))
      const sum=values.reduce((s,v)=>s+Number(v),0)
      const error=values.reduce((s,v)=>s+uncertainty(v),0)
      return {i:r.i,sum,error,values}
    })
    for(const target of [100,1]){
      const agree=sums.filter(r=>r.error<.05*target && Math.abs(r.sum-target)<=r.error+1e-8)
      if(agree.length<Math.max(4,sums.length*.8) || new Set(agree.map(r=>r.values.join('|'))).size<3)continue
      for(const r of sums){
        count('composition totals')
        if(Math.abs(r.sum-target)>Math.max(.02*target,2*r.error)){
          add(r.i,'composition',88,'Check the sum of these components',`${r.values.join(' + ')} = ${print(r.sum)}. In ${agree.length} other rows, the same columns sum to ${target} within rounding.`,'Verify that the columns represent distinct parts of one whole and the row uses the same denominator.',ids,[ref,agree[0].i],'question')
        }
      }
    }
  }
}

function inspectRepeatedCounts(rows,lines,add,count) {
  const tableRates=new Map()
  const bases=new Set()
  for(const s of rows)for(const m of s.matchAll(/\b\d{2,8}\b/g))bases.add(+m[0])
  for(const [i,s] of lines.entries()){
    if(!/[|\t]/.test(s))continue
    for(const cell of cells(s)){
      const f=pct.exec(cell)
      if(!f || f[2] || +f[1]<20 || +f[3]>100 || !f[3].includes('.'))continue
      const key=f[1]
      tableRates.set(key,tableRates.has(key)?null:{p:f[3],i})
    }
  }
  for(const [i,s]of rows.entries()){
    if(/[|\t]/.test(lines[i]) || /weighted|adjusted|imput/i.test(s))continue
    for(const [,n,p]of s.matchAll(/\(\s*n\s*=\s*(\d{2,8})\s*[,;]\s*(\d+\.\d+)\s*%\s*\)/gi)){
      const alt=tableRates.get(n)
      if(!alt || +p>100 || +p<=0 || Math.abs(alt.p-p)<1)continue
      count('repeated counts')
      const d=Math.round(100*n/alt.p)
      if(+alt.p>0 && Number.isSafeInteger(d) && Math.abs(100*n/d-alt.p)<=uncertainty(alt.p)+1e-8 && bases.has(d)){
        add(i,'count-crosscheck',92,'Does this count refer to the same group?',`The text gives ${n} at ${p}%. A table gives ${n} at ${alt.p}%, consistent with a base of ${d}.`,'Confirm the population and denominator in each location. The same count can refer to different groups.',[],[alt.i],'question')
      }
    }
  }
}

function inspectNarrative(lines,rows,add,count) {
  const results=new Map()
  const partitions=new Map()
  const compared=new Set()
  const disagrees=(a,b)=>Math.abs(a-b)>uncertainty(a)+uncertainty(b)+1e-8
  const result=(i,key,mean,sd)=>{
    const seen=results.get(key)
    if(seen && seen.i!==i && !compared.has(key)){
      count('repeated summaries')
      if(disagrees(mean,seen.mean) && disagrees(sd,seen.sd) && Math.abs(mean-seen.mean)<Math.max(+sd,+seen.sd)*.2){
        compared.add(key)
        add(seen.agrees?i:seen.i,'repeated-summary',86,'Does this score describe the same sample?',`${key} appears as ${seen.mean} ± ${seen.sd} and elsewhere as ${mean} ± ${sd}. Both figures differ beyond rounding.`,'Compare the two lines against the output. Check for different groups, time points and measures of spread.',[],[seen.agrees?seen.i:i],'question')
      }else if(seen.mean===mean && seen.sd===sd)seen.agrees=true
    }else if(!seen)results.set(key,{i,mean,sd})
  }
  for(const [i,s]of rows.entries()){
    if(!s || /[|\t]/.test(lines[i]))continue
    for(const [,key,m,d]of s.matchAll(/\b([A-Z][A-Z0-9-]{1,14})\s+(?:scores? of |mean = |had a mean of )(-?\d+\.\d+)\s*(?:\+\/-?|±|, SD = |\(\s*SD = )(\d+\.\d+)/g)){
      if(!['SD','SE','CI','OR','RR'].includes(key))result(i,key,m,d)
    }
    const group=/\b([A-Za-z][A-Za-z0-9-]{2,18}) in (\d+)(?:\/(\d+))? \((\d+(?:\.\d+)?)%\)/g
    const parts=[...s.matchAll(group)]
    for(let k=1;k<parts.length;k++){
      const [a,b]=parts.slice(k-1,k+1)
      if(!/^,? (?:and|or) (?:on |in |for )?$/i.test(s.slice(a.index+a[0].length,b.index)) || a[1]===b[1])continue
      const n=+a[2]+ +b[2]
      if(n<10 || ![a,b].every(r=>(!r[3] || +r[3]===n) && Math.abs(100*r[2]/n-r[4])<=uncertainty(r[4])+1e-8))continue
      const key=[a[1],b[1],n].join('/')
      const old=partitions.get(key)
      if(!old)partitions.set(key,{i,left:a[2],right:b[2],explicit:!!(a[3]&&b[3])})
      else if(old.i!==i && old.left!==a[2] && (old.explicit || a[3]&&b[3]) && !compared.has(key)){
        compared.add(key)
        count('repeated partitions')
        add(old.i,'partition',93,'Two breakdowns give the same total but different counts',`For ${a[1]} and ${b[1]}, the counts are ${old.left} and ${old.right} here, compared with ${a[2]} and ${b[2]} elsewhere. Both pairs add to ${n}.`,'Verify the analysis sample, time point and category definitions in both passages.',[],[i],'question')
      }
    }
    if(!/respectively/i.test(s) || !/\b(?:mean|average)s?\b/i.test(s))continue
    const ranges=[...s.matchAll(/\b([A-Z][A-Z0-9]{1,12})\s*\((\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)(?: [^()]{1,10})?\)/g)]
    const average=/\b(?:average|mean)(?: values?)? of ([^;:()]{5,160}?),?\s+respectively/i.exec(s)
    if(!average || ranges.length<2 || ranges.at(-1).index>average.index)continue
    const means=average[1].split(/,?\s+and\s+|,\s*/).map(v=>/^(\d+(?:\.\d+)?)(?:\s|$)/.exec(v)?.[1])
    if(means.length!==ranges.length || means.some(x=>!x))continue
    for(const [j,[,name,lo,hi]]of ranges.entries()){
      count('ordered ranges')
      const mean=means[j]
      if(+mean+uncertainty(mean)<+lo-uncertainty(lo) || +mean-uncertainty(mean)>+hi+uncertainty(hi)){
        add(i,'ordered-range',93,'Does this average fit the reported range?',`Following the order in “respectively”, ${name} has mean ${mean} and range ${lo} to ${hi}. The average falls outside that range.`,'Check the order, units and each pair of endpoints.',[],[],'question')
      }
    }
  }
}

function inspectProducts(body,h,ref,add,count) {
  if(body.length<6)return
  for(let j=1;j+2<h.length;j++){
    const ids=[j,j+1,j+2]
    if(ids.some(k=>!h[k]||probabilityHeader.test(h[k])))continue
    const entries=[]
    for(const {values:v,i}of body){
      if(v.length!==h.length || !ids.every(k=>/^\d{1,8}\.\d{2,8}$/.test(v[k])))continue
      const [a,b,c]=ids.map(k=>+v[k])
      if(Math.min(a,b,c)<=0)continue
      const [da,db,dc]=ids.map(k=>uncertainty(v[k]))
      const matches=Math.abs(a-b*c)<=da+b*dc+c*db+db*dc+1e-10
      entries.push({i,a,b,c,matches})
    }
    const agree=entries.filter(e=>e.matches)
    if(agree.length<Math.max(6,entries.length*.4) || new Set(agree.map(e=>e.a)).size<5 || new Set(agree.map(e=>e.b)).size<4)continue
    for(const {i,a,b,c,matches}of entries){
      count('column products')
      if(matches || Math.abs(Math.abs(Math.log10(b*c/a))-1)>.0005)continue
      add(i,'column-product',89,'Check a factor of ten in this row',`${b} × ${c} = ${print(b*c)}, compared with ${a}. The product matches the first value within rounding in ${agree.length} other rows.`,'Verify the column definitions, units and decimal positions. This relationship was inferred from other rows.',ids,[ref,...agree.slice(0,2).map(e=>e.i)],'question')
    }
  }
}
