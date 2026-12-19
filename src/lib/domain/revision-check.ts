export function compareFlags(before: string[], after: string[]) {
  const remaining = new Map<string, number>();
  for (const key of before) remaining.set(key, (remaining.get(key) ?? 0) + 1);
  let repeated = 0;
  const added = after.map(key => {
    const n = remaining.get(key) ?? 0;
    if (!n) return true;
    remaining.set(key, n - 1);
    repeated++;
    return false;
  });
  return { added, repeated, missing: before.length - repeated, fresh: after.length - repeated };
}
