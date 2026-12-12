export type Limit = <T>(task: () => Promise<T>) => Promise<T>;

/** Runs at most `max` tasks at once, in the order they were added. */
export function createLimit(max: number): Limit {
  const waiting: (() => void)[] = [];
  let active = 0;
  return async (task) => {
    if (active >= max) await new Promise<void>((go) => waiting.push(go));
    else active++;
    try { return await task(); } finally {
      const next = waiting.shift();
      if (next) next(); else active--;
    }
  };
}

export const sleep = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms).unref(); });

/** Waits for the work, but gives up once `ok` is true after the budget, or at the hard limit whatever `ok` says. */
export function settleWithin(work: Promise<unknown>, o: { budgetMs: number; hardMs: number; ok: () => boolean }): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const poll = setInterval(() => {
      const spent = Date.now() - started;
      if (spent >= o.hardMs || (spent >= o.budgetMs && o.ok())) done(resolve);
    }, Math.min(200, Math.max(5, o.budgetMs / 10)));
    const done = (end: () => void) => { clearInterval(poll); end(); };
    work.then(() => done(resolve), (e) => done(() => reject(e)));
  });
}
