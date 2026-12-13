/** One press that starts a job for several ads. The jobs share the first part of their key, so the bell hears about it once. */
export const batchKey = (batch: string, adId: string): string => `batch:${batch}:${adId}`;
export const batchOf = (key: string | undefined): string | null => /^batch:([^:]+):/.exec(key ?? "")?.[1] ?? null;
