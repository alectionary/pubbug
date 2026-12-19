export function rows<T>(items: T[], identify: (item: T) => string) {
  const counts = new Map<string, number>();
  return items.map((value) => {
    const id = identify(value);
    const occurrence = (counts.get(id) ?? 0) + 1;
    counts.set(id, occurrence);
    return { value, key: id + "-" + occurrence };
  });
}
