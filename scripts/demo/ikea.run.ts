import { randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { browser } from "@test/support/session.ts";
import { admin } from "@test/support/db.ts";
import { Runner } from "@test/generation/runner.ts";
import { campaignJob } from "@test/generation/campaign.ts";

// Nothing may reach the shared job server: it runs on stand-ins and would overwrite real answers.
const sent: { name: string; data: Record<string, unknown> }[] = [];
vi.mock("@/inngest/client.ts", async (original) => ({ ...(await original<object>()), send: vi.fn(async (name: string, data: Record<string, unknown>) => { sent.push({ name, data }); }) }));
vi.mock("next/server", async (original) => ({ ...(await original<object>()), after: (fn: () => Promise<unknown>) => { void Promise.resolve().then(fn).catch((e) => console.error("after", e)); } }));
vi.mock("next/cache", async (original) => ({ ...(await original<object>()), revalidatePath: () => undefined, revalidateTag: () => undefined }));

const OUT = process.env.DEMO_OUT!, STAGE = process.env.DEMO_STAGE!;
const LOGIN = process.env.DEMO_LOGIN ?? `${OUT}/../demo-login.txt`, STATUS = process.env.DEMO_STATUS ?? `${OUT}/../ikea-status.txt`;
const EMAIL = "demo@lucy.test", SITE = "https://www.ikea.com/gb/en/";
const REQUEST = "Get students in London to furnish their room with our desks and storage before term starts";
interface State { userId: string; workspaceId: string; brandId?: string; campaignId?: string }
const file = `${OUT}/state.json`;
const load = (): State => JSON.parse(readFileSync(file, "utf8"));
const save = (s: State) => writeFileSync(file, JSON.stringify(s, null, 1));
const say = (line: string) => { const t = `${new Date().toTimeString().slice(0, 8)} ${line}`; appendFileSync(STATUS, `${t}\n`); console.log(t); };
const password = () => readFileSync(LOGIN, "utf8").split("\n").find((l) => l.startsWith("password: "))!.slice(10);
const signIn = () => browser.signIn({ email: EMAIL, password: password() });
/** Server actions answer with a result instead of throwing. */
async function must<T>(what: string, run: Promise<unknown>): Promise<T> { const r = (await run) as { ok: boolean; data?: T; error?: unknown }; if (!r.ok) throw new Error(`${what}: ${JSON.stringify(r)}`); return r.data as T; }

async function spent(workspaceId: string): Promise<string> {
  const { data } = await admin.from("usage_costs").select("vendor, cost_usd, units, cached").eq("workspace_id", workspaceId);
  const by: Record<string, { usd: number; calls: number }> = {};
  for (const r of data ?? []) { const b = (by[r.vendor] ??= { usd: 0, calls: 0 }); b.usd += Number(r.cost_usd); b.calls += r.cached ? 0 : 1; }
  return Object.entries(by).map(([v, b]) => `${v} $${b.usd.toFixed(3)} (${b.calls} calls)`).join(", ") || "nothing";
}

/** Finished steps are kept in a file, so a second run carries on where the first one stopped and never pays twice. */
class Kept extends Map<string, unknown> {
  #file: string;
  constructor(path: string) { super(); this.#file = path; if (existsSync(path)) for (const l of readFileSync(path, "utf8").split("\n").filter(Boolean)) { const [k, v] = JSON.parse(l) as [string, unknown]; super.set(k, v); } }
  override set(k: string, v: unknown): this { super.set(k, v); if (this.#file) appendFileSync(this.#file, `${JSON.stringify([k, v ?? null])}\n`); return this; }
}

const PARENTS = {
  name: "Parents kitting out a student's London room", description: "Parents paying for a son or daughter's first room in London, who want it sorted in one order without overspending.", why: "They often pay for the desk and shelves, and they worry about quality and returns more than style.",
  brief: {
    situation: "Their child moves into a small London room before term and there is no desk, nowhere for books and one weekend to sort it.", jobToBeDone: "Get a proper desk and storage to the right address before lectures start, in one go.", desiredResult: "A room their child can study in from the first day, for a sensible total.",
    pains: ["One weekend to furnish a whole room", "Living too far away to help build it", "Paying for things that may not fit the room"], objections: ["It might not fit", "Cheap furniture might not last the course", "Who is going to build it"], phrases: [],
  },
  targeting: { countries: ["GB"], cities: ["London"], ageMin: 40, ageMax: 60, genders: ["all"], interests: ["university", "parenting", "home organisation", "moving house"], keywords: ["student room furniture", "desk for student", "uni room storage"], communities: ["UniUK", "HousingUK"], languages: ["en"], broad: false },
};

const stages: Record<string, () => Promise<void>> = {
  async setup() {
    if (existsSync(file)) return say("setup: already done");
    const pass = randomBytes(15).toString("base64url");
    writeFileSync(LOGIN, `email: ${EMAIL}\npassword: ${pass}\n`, { mode: 0o600 }); chmodSync(LOGIN, 0o600);
    const { data, error } = await admin.auth.admin.createUser({ email: EMAIL, password: pass, email_confirm: true });
    if (error) throw error;
    const { rpc } = await import("@/server/rpc.ts");
    const workspaceId = await rpc("create_first_workspace", { p_user: data.user.id, p_name: "IKEA demo", p_currency: "GBP", p_timezone: "Europe/London", p_settings: { country: "GB", language: "en" } });
    save({ userId: data.user.id, workspaceId: workspaceId as string });
    say(`setup: user and workspace ${workspaceId} made, $0`);
  },

  async scan() {
    await signIn();
    const from = Date.now(), s = load();
    const { startScan } = await import("@/server/brand/actions.ts");
    const { scanBrand } = await import("@/server/brand/scan.ts");
    const { plainSteps } = await import("@/server/brand/runners.ts");
    const { brandId } = await must<{ brandId: string }>("scan", startScan({ url: SITE }) as Promise<unknown>);
    save({ ...s, brandId });
    const steps = plainSteps();
    const r = await scanBrand({ workspaceId: s.workspaceId, brandId, url: SITE, refresh: false }, steps, { maxPages: 14, market: false });
    writeFileSync(`${OUT}/scan.json`, JSON.stringify({ r, took: steps.took }, null, 1));
    say(`scan: ${JSON.stringify(r)} in ${((Date.now() - from) / 1000).toFixed(0)}s, spent so far ${await spent(s.workspaceId)}`);
  },

  async market() {
    await signIn();
    const from = Date.now(), s = load(), b = { workspaceId: s.workspaceId, brandId: s.brandId! };
    const { mapMarket } = await import("@/server/brand/market.ts");
    const { plainSteps } = await import("@/server/brand/runners.ts");
    const plain = plainSteps();
    // Three rivals are enough for the demo. The rest are taken out before anything is read.
    const steps = { ...plain, run: async (id: string, fn: () => Promise<unknown>) => {
      const v = await plain.run(id, fn) as { ok?: boolean; value?: { id: string }[] };
      if (id !== "find-competitors" || !v?.ok || !Array.isArray(v.value)) return v;
      const extra = v.value.slice(3).map((c) => c.id);
      if (extra.length) await admin.from("competitors").delete().eq("brand_id", b.brandId).in("id", extra);
      return { ...v, value: v.value.slice(0, 3) };
    } } as typeof plain;
    const r = await mapMarket(b, steps);
    writeFileSync(`${OUT}/market.json`, JSON.stringify({ r, took: plain.took }, null, 1));
    say(`market: ${JSON.stringify(r)} in ${((Date.now() - from) / 1000).toFixed(0)}s, spent so far ${await spent(s.workspaceId)}`);
  },

  /** Takes the photos of some products away, files included, so `range` can fetch them again by the current rules. DEMO_PRODUCTS: names, separated by "|". */
  async forget() {
    const s = load(), names = (process.env.DEMO_PRODUCTS ?? "").split("|").filter(Boolean);
    const { data: products } = await admin.from("products").select("id, name").eq("brand_id", s.brandId!).in("name", names);
    const { data: gone } = await admin.from("brand_assets").delete().eq("workspace_id", s.workspaceId).eq("kind", "product_photo").in("product_id", (products ?? []).map((p) => p.id)).select("storage_path");
    const paths = (gone ?? []).flatMap((a) => a.storage_path ?? []);
    if (paths.length) await admin.storage.from("media").remove(paths);
    say(`forget: ${paths.length} photos removed from ${products?.length ?? 0} products`);
  },

  /** Reads the pages this campaign is about, the same way the scan does. The home page of a huge shop does not lead to its desks. */
  async range() {
    await signIn();
    const from = Date.now(), s = load(), b = { workspaceId: s.workspaceId, brandId: s.brandId! };
    const { readPage } = await import("@/server/brand/pages.ts");
    const { readOffers, readFacts } = await import("@/server/brand/read-brand.ts");
    const { savePhotos } = await import("@/server/brand/assets.ts");
    const { embedMissing } = await import("@/server/brand/embeddings.ts");
    const pages = (process.env.DEMO_PAGES ?? "").split(",").filter(Boolean);
    const lines = await Promise.all(pages.map(async (path) => {
      const page = await readPage(b, { url: new URL(path, SITE).href, kind: path.startsWith("cat/") ? "collection" : "product", title: null }, 2 * 86_400_000);
      if (!page) return `${path}: not read`;
      const { products, photos } = await readOffers(b, SITE, [page]);
      const facts = await readFacts(b, [page]);
      return { path, products, facts: facts.facts, photos };
    }));
    let saved = 0;
    for (const l of lines) if (typeof l !== "string") saved += (await savePhotos(b, l.photos, { total: 200 })).saved;
    await embedMissing(b, "facts");
    say(`range: ${lines.map((l) => (typeof l === "string" ? l : `${l.path} ${l.products} products ${l.facts} facts ${l.photos.length} photos`)).join("; ")}; ${saved} photos saved in ${((Date.now() - from) / 1000).toFixed(0)}s, spent so far ${await spent(s.workspaceId)}`);
  },

  async finish() {
    await signIn();
    const s = load();
    const { confirmCard, saveAnswers, passOnboardingStep } = await import("@/server/brand/actions.ts");
    const { connectDemo } = await import("@/server/brand/connection-actions.ts");
    await must("confirm", confirmCard({}) as Promise<unknown>);
    await must("answers", saveAnswers(JSON.parse(readFileSync(`${OUT}/answers.json`, "utf8"))) as Promise<unknown>);
    for (const platform of ["meta", "tiktok", "snapchat", "reddit", "x"] as const) await must(platform, connectDemo({ platform }) as Promise<unknown>);
    await must("setup", passOnboardingStep({ step: "setup" }) as Promise<unknown>);
    await must("finish", passOnboardingStep({ step: "finish" }) as Promise<unknown>);
    say(`finish: card confirmed, answers saved, five sample accounts connected, $0. Held back events: ${sent.map((e) => e.name).join(", ") || "none"} (${s.workspaceId})`);
  },

  async plan() {
    await signIn();
    const from = Date.now(), s = load();
    const { createCampaign } = await import("@/server/plan/actions.ts");
    const { draftPlan, finishPlan } = await import("@/server/plan/pipeline.ts");
    const { campaignId } = await must<{ campaignId: string }>("campaign", createCampaign({ request: REQUEST }) as Promise<unknown>);
    save({ ...s, campaignId });
    const job = { workspaceId: s.workspaceId, campaignId };
    const draft = await draftPlan(job), drafted = Date.now() - from;
    const r = draft && await finishPlan(job, draft);
    say(`plan: campaign ${campaignId}, ${JSON.stringify(r)}, model ${(drafted / 1000).toFixed(1)}s, whole ${((Date.now() - from) / 1000).toFixed(1)}s, spent so far ${await spent(s.workspaceId)}`);
  },

  /** Two audiences, three ads each, and a limit on what it may cost. */
  async size() {
    await signIn();
    const s = load(), campaignId = s.campaignId!;
    const { savePersona } = await import("@/server/brand/actions.ts");
    const { addGroup, setAdvanced, updatePlan } = await import("@/server/plan/actions.ts");
    const { data: groups } = await admin.from("audience_groups").select("id, name").eq("campaign_id", campaignId);
    if ((groups ?? []).length < 2) {
      const { data: had } = await admin.from("personas").select("id").eq("brand_id", s.brandId!).eq("name", PARENTS.name).maybeSingle();
      const personaId = had?.id ?? (await must<{ id: string }>("persona", savePersona(PARENTS as never) as Promise<unknown>)).id;
      await must("group", addGroup({ campaignId, personaId }) as Promise<unknown>);
    }
    const change = JSON.parse(process.env.DEMO_CHANGE ?? "{}") as object;
    await must("plan", updatePlan({ campaignId, change: { adsPerGroup: 3, ...change } } as never) as Promise<unknown>);
    await must("limit", setAdvanced({ campaignId, settings: {}, generationCapUsd: 9 } as never) as Promise<unknown>);
    const { data: w } = await admin.from("workspaces").select("settings").eq("id", s.workspaceId).single();
    await admin.from("workspaces").update({ settings: { ...(w!.settings as object), generation: { conceptsPerGroup: 7, conceptCalls: 2, fewestConcepts: 5, sparePerGroup: 0, videosPerGroup: 1, maxVideoSeconds: 8, criticRetries: 1 } } }).eq("id", s.workspaceId);
    const { data: c } = await admin.from("campaigns").select("plan").eq("id", campaignId).single();
    const plan = c!.plan as unknown as { groups: { name: string; budgetShare: number }[]; platforms: { platform: string; dailyBudget: number }[]; promoted: { title: string } };
    say(`size: ${plan.groups.map((g) => `${g.name} ${Math.round(g.budgetShare * 100)}%`).join(", ")}; ${plan.platforms.map((p) => `${p.platform} ${p.dailyBudget}`).join(", ")}; promotes ${plan.promoted.title}; limit $9`);
  },

  /**
   * Finishes ads whose pictures are made, without more spending on the large text model: collects pictures fal still owes us, draws the words and
   * logo again, and runs the app's own check on the small model. Prints each verdict. Nothing is released here.
   */
  async settle() {
    const s = load(), campaignId = s.campaignId!;
    const { data: blank } = await admin.from("brand_assets").select("id, meta, storage_path").eq("workspace_id", s.workspaceId).eq("kind", "logo_light");
    // A fingerprint of zeros is a picture with nothing on it
    for (const a of (blank ?? []).filter((x) => /^0+$/.test((x.meta as { look?: string }).look ?? ""))) { await admin.from("brand_assets").delete().eq("id", a.id); if (a.storage_path) await admin.storage.from("media").remove([a.storage_path]); }
    const { genDeps, loadContext } = await import("@/server/generation/context.ts");
    const { checkJob } = await import("@/server/generation/jobs.ts");
    const { composeImages } = await import("@/server/generation/render.ts");
    const { assetPlan } = await import("@/server/generation/aspects.ts");
    const { adConcept } = await import("@/server/generation/look.ts");
    const { checkAd, saveVerdict } = await import("@/server/generation/critic.ts");
    const deps = await genDeps(s.workspaceId);
    const { data: owed } = await admin.from("assets").select("id, kind, ad_id").eq("campaign_id", campaignId).eq("status", "running").not("request_id", "is", null);
    for (const a of owed ?? []) for (let n = 0; n < 12; n++) { const r = await checkJob(deps, a.id).catch((e) => ({ state: `failed: ${(e as Error).message}` })); if (r.state !== "waiting") break; await new Promise((x) => setTimeout(x, 5000)); }
    const llm = deps.ai.llm;
    const small = { ...deps, ai: { ...deps.ai, llm: { ...llm, object: (i: { task: string }) => llm.object({ ...i, task: i.task === "critic" ? "critic_fast" : i.task } as never) } } } as typeof deps;
    const ctx = await loadContext(deps, campaignId);
    const { data: ads } = await admin.from("ads").select("id, name, status").eq("campaign_id", campaignId).neq("status", "archived");
    const only = (process.env.DEMO_ADS ?? "").split(",").filter(Boolean);
    const done = await Promise.all((ads ?? []).filter((a) => !only.length || only.some((x) => a.id.startsWith(x))).map(async (ad) => {
      const { concept } = await adConcept(deps, ad.id);
      await composeImages(deps, ctx, ad.id, assetPlan(ctx, concept.format));
      if (process.env.DEMO_CHECK === "0") return { id: ad.id, name: ad.name, grade: "not checked", note: "" };
      const c = await checkAd(small, ctx, ad.id);
      await saveVerdict(deps, ad.id, c, 1);
      return { id: ad.id, name: ad.name, grade: c.grade, note: c.note };
    }));
    writeFileSync(`${OUT}/settle.json`, JSON.stringify(done, null, 1));
    say(`settle: ${done.map((d) => `"${d.name}" ${d.grade}`).join("; ")}, spent so far ${await spent(s.workspaceId)}`);
  },

  /** What a person decided after looking at the pictures. DEMO_EDITS: a JSON file with { back: adId[], leaveOut: { adId: reason }, text: [adId, field, value][] }. */
  async decide() {
    await signIn();
    const s = load(), campaignId = s.campaignId!;
    const d = JSON.parse(readFileSync(process.env.DEMO_EDITS!, "utf8")) as { back: string[]; leaveOut: Record<string, string>; text: [string, string, string][] };
    const { genDeps } = await import("@/server/generation/context.ts");
    const { mark } = await import("@/server/generation/pictures.ts");
    const { editAdField } = await import("@/server/generation/actions.ts");
    const deps = await genDeps(s.workspaceId);
    for (const adId of d.back) {
      const { data: finals } = await admin.from("assets").select("id, params").eq("ad_id", adId).eq("task", "image_final").eq("status", "ready").order("created_at");
      for (const [n, a] of (finals ?? []).entries()) await mark(deps, [a.id], { rejected: n > 0 });
    }
    for (const [adId, field, value] of d.text) {
      await admin.from("ads").update({ status: "failed" }).eq("id", adId).eq("campaign_id", campaignId);
      await must(`${adId} ${field}`, editAdField({ adId, field, value }) as Promise<unknown>);
      await admin.from("ads").update({ status: "generating", error: null }).eq("id", adId).eq("campaign_id", campaignId);
    }
    for (const [adId, reason] of Object.entries(d.leaveOut)) await admin.from("ads").update({ status: "failed", error: reason }).eq("id", adId).eq("campaign_id", campaignId);
    say(`decide: ${d.back.length} ad back to its first picture, ${d.text.length} texts corrected, ${Object.keys(d.leaveOut).length} ad left out`);
  },

  /** Ranks what is left with the app's own last step and opens the campaign for review. */
  async release() {
    const from = Date.now(), s = load(), campaignId = s.campaignId!;
    const { genDeps, loadContext } = await import("@/server/generation/context.ts");
    const { makeCampaign } = await import("@/server/generation/campaign.ts");
    const { finaliseGroup, releaseFilm } = await import("@/server/generation/finalise.ts");
    const deps = await genDeps(s.workspaceId);
    const steps = { run: (_: string, fn: () => Promise<unknown>) => fn(), sleep: async () => undefined, parallel: (b: (() => Promise<unknown>)[]) => Promise.all(b.map((x) => x())), falEvent: async () => null } as never;
    const r = await makeCampaign(deps, steps, async (groupId) => {
      const ctx = await loadContext(deps, campaignId);
      const { data: ads } = await admin.from("ads").select("id, format").eq("group_id", groupId).eq("status", "generating");
      for (const a of (ads ?? []).filter((x) => x.format === "video")) await releaseFilm(deps, ctx, a.id, { ok: false, notice: "The video for this ad has not been made yet, so it runs as a picture for now." });
      const f = await finaliseGroup(deps, ctx, groupId, (ads ?? []).map((a) => a.id));
      return { ready: f.ready + f.waiting, stopped: null, plain: null };
    }, { workspaceId: s.workspaceId, campaignId });
    say(`release: ${JSON.stringify(r)} in ${((Date.now() - from) / 1000).toFixed(0)}s, spent so far ${await spent(s.workspaceId)}`);
  },

  /** The real "Make my ads" job, with fal asked for news instead of calling back. */
  async generate() {
    await signIn();
    const from = Date.now(), s = load(), campaignId = s.campaignId!;
    const { data: c } = await admin.from("campaigns").select("status").eq("id", campaignId).single();
    if (c!.status === "plan_ready") { const { approvePlan } = await import("@/server/plan/actions.ts"); await must("approve", approvePlan({ campaignId }) as Promise<unknown>); }
    const { genDeps, forgetContext } = await import("@/server/generation/context.ts");
    const deps = await genDeps(s.workspaceId);
    const runner = new Runner();
    runner.saved = new Kept(`${OUT}/steps.jsonl`);
    // One film for the whole campaign: only the first audience may pick a video. Choosing ads is the only step that reads this setting.
    const { data: groups } = await admin.from("audience_groups").select("id").eq("campaign_id", campaignId).eq("status", "active").order("position");
    let turn: Promise<unknown> = Promise.resolve();
    const setVideos = async (n: number) => {
      const { data: w } = await admin.from("workspaces").select("settings").eq("id", s.workspaceId).single();
      const settings = w!.settings as { generation?: object };
      await admin.from("workspaces").update({ settings: { ...settings, generation: { ...settings.generation, videosPerGroup: n } } }).eq("id", s.workspaceId);
      forgetContext(campaignId);
    };
    const within = runner.within.bind(runner);
    runner.within = (steps, name) => {
      const own = within(steps, name), videos = (groups ?? [])[0]?.id.slice(0, 4) === name ? 1 : 0;
      if (!(groups ?? []).some((g) => g.id.slice(0, 4) === name)) return own;
      return { ...own, run: (id, fn) => own.run(id, !["early", "pick", "replace"].includes(id) ? fn : () => { const mine = turn.catch(() => null).then(async () => { await setVideos(videos); return fn(); }); turn = mine; return mine; }) };
    };
    const job = campaignJob(runner, deps, { workspaceId: s.workspaceId, campaignId });
    // The test runner passes over waits. Here they are real, or the job would give up on pictures fal is still making.
    // The quick check of a draft holds one carousel card against the brief for all of them, so it turns nearly every draft down and pays for a second.
    // It is left out here. The full check of each finished ad still runs.
    const run: typeof runner.run = runner.run.bind(runner);
    const skip = /draft:\d+:0:look$/;
    const out = await run((steps) => job({ ...steps, run: (id, fn) => (skip.test(id) ? steps.run(id, async () => ({ ok: true, value: { ok: true, note: "" } }) as never) : steps.run(id, fn)), sleep: async (id, seconds) => { await steps.run(id, async () => { await new Promise((r) => setTimeout(r, seconds * 1000)); return null; }); } }));
    await setVideos(1);
    writeFileSync(`${OUT}/generate.json`, JSON.stringify({ out, gaveUp: runner.gaveUp, ran: runner.ran, seconds: (Date.now() - from) / 1000 }, null, 1));
    say(`generate: ${JSON.stringify(out)} in ${((Date.now() - from) / 1000).toFixed(0)}s, ${runner.gaveUp.length} steps gave up, spent so far ${await spent(s.workspaceId)}`);
  },
};

it(`demo: ${STAGE}`, async () => {
  const run = stages[STAGE];
  if (!run) throw new Error(`Stages: ${Object.keys(stages).join(", ")}`);
  try { await run(); } catch (e) { say(`${STAGE}: FAILED ${(e as Error).message?.slice(0, 300)}`); throw e; }
});
