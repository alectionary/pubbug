const PROCESS_CACHE_KEY = Symbol.for("pubbug.processCache.v1");

type Registry = Map<string, unknown>;

function registry(): Registry {
  const holder = globalThis as Record<PropertyKey, unknown>;
  let map = holder[PROCESS_CACHE_KEY] as Registry | undefined;
  if (!map) {
    map = new Map<string, unknown>();
    holder[PROCESS_CACHE_KEY] = map;
  }
  return map;
}

export function getProcessSingleton<T>(key: string, create: () => T): T {
  const map = registry();
  if (map.has(key)) return map.get(key) as T;
  const value = create();
  map.set(key, value);
  return value;
}

export function getProcessSlot<T>(key: string, initial?: T): { value: T | undefined } {
  return getProcessSingleton(key, () => ({ value: initial }));
}

export function getProcessMap<K, V>(key: string): Map<K, V> {
  return getProcessSingleton(key, () => new Map<K, V>());
}

export function getProcessWeakMap<K extends object, V>(key: string): WeakMap<K, V> {
  return getProcessSingleton(key, () => new WeakMap<K, V>());
}

export function touchBoundedLru<K, V>(map: Map<K, V>, key: K): V | undefined {
  const value = map.get(key);
  if (value === undefined) return undefined;
  map.delete(key);
  map.set(key, value);
  return value;
}

export function setBoundedLru<K, V>(map: Map<K, V>, key: K, value: V, maxSize: number): void {
  if (map.has(key)) {
    map.delete(key);
  } else {
    while (map.size >= maxSize) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
  }
  map.set(key, value);
}

export function getProcessLazyArray<T>(key: string, load: () => T[]): { ensure: () => T[]; proxy: T[] } {
  const holder = getProcessSingleton(key, () => ({
    items: [] as T[],
    loaded: false,
  }));
  function ensure(): T[] {
    if (!holder.loaded) {
      holder.items.push(...load());
      holder.loaded = true;
    }
    return holder.items;
  }
  const proxy = new Proxy(holder.items, {
    get(target, prop) {
      ensure();
      const val: unknown = Reflect.get(target, prop, target);
      return typeof val === "function"
        ? (val as (...args: unknown[]) => unknown).bind(target)
        : val;
    },
    has(target, prop) {
      ensure();
      return Reflect.has(target, prop);
    },
    ownKeys(target) {
      ensure();
      return Reflect.ownKeys(target);
    },
    getOwnPropertyDescriptor(target, prop) {
      ensure();
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
  });
  return { ensure, proxy };
}
