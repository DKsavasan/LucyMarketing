import { vi } from "vitest";

/** One browser: the cookies and headers that next/headers would give the server. Call before importing anything from src/server. */
const jar = new Map<string, string>();
let incoming = new Headers();
const store = {
  getAll: () => [...jar].map(([name, value]) => ({ name, value })),
  get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
  has: (name: string) => jar.has(name),
  set: (name: string, value: string, options?: { maxAge?: number }) => { if (value === "" || options?.maxAge === 0) jar.delete(name); else jar.set(name, value); },
  delete: (name: string) => { jar.delete(name); },
};
vi.mock("next/headers", () => ({ cookies: async () => store, headers: async () => incoming }));

export const browser = {
  cookies: store,
  clear: () => { jar.clear(); incoming = new Headers(); },
  headers: (h: Record<string, string>) => { incoming = new Headers(h); },
  /** Where a server function sent the browser, or null when it did not redirect. */
  async redirectOf(run: () => Promise<unknown>): Promise<string | null> {
    try { await run(); return null; } catch (e) {
      const digest = String((e as { digest?: unknown }).digest ?? "");
      if (!digest.startsWith("NEXT_REDIRECT")) throw e;
      return digest.split(";")[2] ?? "";
    }
  },
  async signIn(person: { email: string; password: string }) {
    const { userDb } = await import("@/server/db.ts");
    jar.clear();
    const { error } = await (await userDb()).auth.signInWithPassword({ email: person.email, password: person.password });
    if (error) throw error;
  },
};
