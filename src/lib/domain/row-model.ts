export type RowModel = { bias: number; weights: number[] };

export function rowProminence(model: RowModel, features: readonly number[]) {
  if (features.length !== model.weights.length || !features.every(Number.isFinite)) return null;
  let sum = model.bias;
  for (const [i, weight] of model.weights.entries()) sum += weight * (features[i] ?? 0);
  return Number.isFinite(sum) ? 1 / (1 + Math.exp(-sum)) : null;
}
