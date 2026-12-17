export type Trace = {
  slug: string;
  pdf?: boolean;
  doi: string;
  revision: string;
  url: string;
  sha256: string;
  sheet: string;
  pairs: string[];
  start: number;
  scale: string;
  offset: string;
  limit: string;
  values: Record<string, string[]>;
};

function decimal(raw: string) {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(raw);
  if (!match) throw new Error("Missing or invalid workbook value");
  const fraction = match[3] ?? "";
  return { n: BigInt((match[1] ?? "") + (match[2] ?? "") + fraction), exp: Number(match[4] ?? 0) - fraction.length };
}

export function compareRows(trace: Trace, pair: string, shift: number) {
  const [x="",y=""] = pair.split("/");
  const left = trace.values[x] ?? [];
  const right = trace.values[y] ?? [];
  if (!left.length || left.length !== right.length || Math.abs(shift) >= left.length) throw new Error("Invalid overlap");
  const m = decimal(trace.scale), b = decimal(trace.offset), limit = decimal(trace.limit);
  return right.flatMap((raw,i) => {
    if (i+shift < 0 || i+shift >= left.length) return [];
    const source = left[i+shift] ?? "";
    const a = decimal(source), target = decimal(raw);
    const exp = Math.min(a.exp+m.exp,b.exp,target.exp,limit.exp);
    const unit = (power:number) => 10n ** BigInt(power-exp);
    const delta = target.n*unit(target.exp)-a.n*m.n*unit(a.exp+m.exp)-b.n*unit(b.exp);
    const distance = delta < 0n ? -delta : delta;
    return [{row: trace.start+i, source, raw, matches: distance <= limit.n*unit(limit.exp), difference: Number(distance+"e"+exp)}];
  });
}
