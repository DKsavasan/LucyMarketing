import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { cron, NonRetriableError } from "inngest";
import { IntegrationError } from "@marketone/integrations";

const calls: { what: string; arg: Record<string, unknown> }[] = [];
vi.mock("@/server/notify.ts", () => ({ notify: async (arg: Record<string, unknown>) => void calls.push({ what: "notify", arg }) }));
vi.mock("@/server/progress.ts", () => ({ progress: async (arg: Record<string, unknown>) => void calls.push({ what: "progress", arg }) }));
const { inngest, on, send, PLAIN_ERROR } = await import("@/inngest/client.ts");
const { jobDefaults, onFailed, plainMessage } = await import("@/inngest/defaults.ts");

const id = "11111111-1111-4111-8111-111111111111";

describe("sending events", () => {
  it("fills defaults and refuses a bad payload before anything is sent", async () => {
    const spy = vi.spyOn(inngest, "send").mockResolvedValue({ ids: [] });
    await send("brand/scan.requested", { workspaceId: id, brandId: id, url: "https://example.com" }, { id: "once" });
    expect(spy).toHaveBeenCalledWith({ name: "brand/scan.requested", id: "once", data: { workspaceId: id, brandId: id, url: "https://example.com", refresh: false } });
    await expect(send("brand/scan.requested", { workspaceId: "x", brandId: id, url: "https://example.com" })).rejects.toThrow(/workspaceId/);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});

describe("job defaults", () => {
  it("type checks in a job, with the event's own fields", () => {
    const fn = inngest.createFunction(
      {
        id: "type-check", triggers: [on("brand/scan.requested")], ...jobDefaults({ provider: "firecrawl" }),
        onFailure: onFailed("brand/scan.requested", { step: "scan", title: "Stopped", subject: (d) => ({ type: "brand", id: d.brandId }) }),
      },
      async ({ event, step }) => {
        expectTypeOf(event.data.refresh).toEqualTypeOf<boolean>();
        const hook = await step.waitForEvent("w", { event: on("fal/webhook.received"), timeout: "1m" });
        expectTypeOf(hook?.data.requestId).toEqualTypeOf<string | undefined>();
        return event.data.url;
      },
    );
    expect(fn.opts.concurrency).toEqual([{ limit: 10, key: "event.data.workspaceId", scope: "fn" }, { limit: 20, key: '"provider-firecrawl"', scope: "env" }]);
    const timed = inngest.createFunction({ id: "type-check-cron", triggers: [cron("0 * * * *")], ...jobDefaults({ perWorkspace: null }) }, async () => null);
    expect(timed.opts).toMatchObject({ retries: 3 });
    expect("concurrency" in timed.opts).toBe(false);
  });
});

describe("when a job gives up", () => {
  const run = (error: Error, mark?: (d: { brandId: string }, m: string) => Promise<void>) =>
    onFailed("brand/scan.requested", { step: "scan", title: "The scan stopped", subject: (d) => ({ type: "brand", id: d.brandId }), href: () => "/brand", mark })(
      { event: { data: { run_id: "r1", event: { data: { workspaceId: id, brandId: "b1" } } } }, error });

  it("marks the rows, ends the live progress and leaves one notification", async () => {
    const plain = new Error("This service is busy.");
    plain.name = PLAIN_ERROR;
    const mark = vi.fn(async () => {});
    await run(plain, mark);
    expect(mark).toHaveBeenCalledWith(expect.objectContaining({ brandId: "b1" }), "This service is busy.");
    expect(calls.find((c) => c.what === "progress")?.arg).toMatchObject({ workspaceId: id, subject: { type: "brand", id: "b1" }, status: "failed", detail: { message: "This service is busy." } });
    expect(calls.find((c) => c.what === "notify")?.arg).toMatchObject({ title: "The scan stopped", href: "/brand", dedupeKey: "failed:r1" });
  });
  it("still notifies when marking fails, and never shows a raw error", async () => {
    calls.length = 0;
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    await run(new Error("duplicate key value violates unique constraint"), async () => { throw new Error("db down"); });
    expect(String(calls.find((c) => c.what === "notify")?.arg.body)).not.toContain("constraint");
    quiet.mockRestore();
  });
  it("finds the plain wording inside wrapped errors", () => {
    const inner = Object.assign(new Error("Top up the account."), { name: PLAIN_ERROR });
    expect(plainMessage(new Error("step failed", { cause: inner }))).toBe("Top up the account.");
  });
});

describe("vendor errors inside a step", () => {
  const Vendor = inngest["options"].middleware![0]!;
  const wrap = (error: unknown) => new Vendor({ client: inngest }).wrapStepHandler!({ next: () => Promise.reject(error) } as never).catch((e: unknown) => e as Error);
  const vendorError = (retryable: boolean) => new IntegrationError({ vendor: "fal", kind: "quota", message: "402 raw", plain: "Out of credit.", retryable });
  it("keeps the plain wording and stops retrying what cannot work", async () => {
    expect(await wrap(vendorError(false))).toBeInstanceOf(NonRetriableError);
    const again = (await wrap(vendorError(true))) as Error;
    expect(again).not.toBeInstanceOf(NonRetriableError);
    expect(again).toMatchObject({ name: PLAIN_ERROR, message: "Out of credit." });
    const other = new Error("x");
    expect(await wrap(other)).toBe(other);
  });
});
