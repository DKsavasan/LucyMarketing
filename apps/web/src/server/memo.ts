/** Small per-process cache for rows that rarely change. A failed load is not kept. */
export function memo<T>(ttlMs: number, maxEntries = 500) {
  const entries = new Map<string, { value: Promise<T>; expires: number }>();
  return {
    get(key: string, load: () => Promise<T>): Promise<T> {
      const hit = entries.get(key);
      if (hit && hit.expires > Date.now()) return hit.value;
      const value = load();
      entries.delete(key);
      entries.set(key, { value, expires: Date.now() + ttlMs });
      value.catch(() => { if (entries.get(key)?.value === value) entries.delete(key); });
      if (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
      return value;
    },
    delete: (key: string) => void entries.delete(key),
    clear: () => entries.clear(),
  };
}
