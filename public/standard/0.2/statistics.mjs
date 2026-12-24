function logGamma(z) {
  const g = 7
  const p = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028,
    771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ]
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z)
  }
  const shifted = z - 1
  let x = p[0] ?? 0
  for (let i = 1; i < g + 2; i++) {
    x += (p[i] ?? 0) / (shifted + i)
  }
  const t = shifted + g + 0.5
  return (
    0.5 * Math.log(2 * Math.PI) +
    (shifted + 0.5) * Math.log(t) -
    t +
    Math.log(x)
  )
}

function betacf(a, b, x) {
  const maxIter = 200
  const eps = 3e-12
  const fpMin = 1e-30
  const qab = a + b
  const qap = a + 1
  const qam = a - 1
  let c = 1
  let d = 1 - (qab * x) / qap
  if (Math.abs(d) < fpMin) d = fpMin
  d = 1 / d
  let h = d
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2 * m
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2))
    d = 1 + aa * d
    if (Math.abs(d) < fpMin) d = fpMin
    c = 1 + aa / c
    if (Math.abs(c) < fpMin) c = fpMin
    d = 1 / d
    h *= d * c
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2))
    d = 1 + aa * d
    if (Math.abs(d) < fpMin) d = fpMin
    c = 1 + aa / c
    if (Math.abs(c) < fpMin) c = fpMin
    d = 1 / d
    const del = d * c
    h *= del
    if (Math.abs(del - 1) < eps) return h
  }
  throw new Error("F tail did not converge")
}

function regularizedBeta(x, a, b) {
  if (x <= 0) return 0
  if (x >= 1) return 1
  const bt = Math.exp(
    logGamma(a + b) -
      logGamma(a) -
      logGamma(b) +
      a * Math.log(x) +
      b * Math.log1p(-x),
  )
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b
}

export function pFromF(f, df1, df2) {
  if (f < 0 || df1 <= 0 || df2 <= 0) return NaN
  const x = df2 / (df2 + df1 * f)
  return regularizedBeta(x, df2 / 2, df1 / 2)
}

function choose(n,k) {
  let total=1n
  for (let i=1;i<=Math.min(k,n-k);i++) total=total*BigInt(n+1-i)/BigInt(i)
  return total
}

export function fisher(a,n,b,m) {
  if (![a,n,b,m].every(i=>Number.isSafeInteger(i) && i>=0) || a>n || b>m || n<1 || m<1 || n+m>20000) {
    throw new Error("Use events and total for each group, up to 20,000 people combined")
  }
  const events=a+b
  const observed=choose(n,a)*choose(m,b)
  const first=Math.max(0,events-m)
  const last=Math.min(n,events)
  let weight=choose(n,first)*choose(m,events-first)
  let tail=0n
  for(let k=first;k<=last;k++) {
    if (weight<=observed) tail+=weight
    if (k<last) weight=weight*BigInt(n-k)*BigInt(events-k)/(BigInt(k+1)*BigInt(m-events+k+1))
  }
  return [tail,choose(n+m,events)]
}
