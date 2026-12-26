export const priorities = {
  first: "Check first",
  review: "Worth a look",
  small: "Small gap",
  unknown: "Impact unclear",
} as const;

export type Priority = keyof typeof priorities;
export type ReviewPriority = {
  level: Priority;
  reason: string;
  rank: number;
};

export function isPriority(value: string): value is Priority {
  return Object.hasOwn(priorities, value);
}

export function priority(level: Priority, reason: string, order = 0): ReviewPriority {
  const base = { first: 3, review: 2, unknown: 1, small: 0 };
  return { level, reason, rank: base[level] + Math.max(0, Math.min(0.99, order)) };
}
