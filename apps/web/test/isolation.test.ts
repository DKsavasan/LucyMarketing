import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { browser } from "./support/session.ts";
import { hasLocalDb, makePerson, removePeople, type Person } from "./support/db.ts";
import { fill, readSchema, sql, type Any } from "./support/rows.ts";

const sent: { name: string; data: Record<string, unknown> }[] = [];
vi.mock("@/inngest/client.ts", () => ({ send: async (name: string, data: Record<string, unknown>) => { sent.push({ name, data }); } }));
vi.mock("@/server/report.ts", () => ({ reportError: () => {} }));

const actions = {
  ...(await import("@/server/plan/actions.ts")), ...(await import("@/server/generation/actions.ts")), ...(await import("@/server/publish/actions.ts")), ...(await import("@/server/results/actions.ts")),
  ...(await import("@/server/learning/actions.ts")), ...(await import("@/server/settings/actions.ts")), ...(await import("@/server/brand/actions.ts")), ...(await import("@/server/brand/connection-actions.ts")),
} as unknown as Record<string, (input: Any) => Promise<{ ok: boolean; data?: unknown; error?: { message: string } }>>;
const { undoChange: undoAdChange } = (await import("@/components/ads/actions.ts")) as unknown as typeof actions;
const { requireAd, requireCampaign, WORKSPACE_COOKIE } = await import("@/server/access.ts");
const admins = { ...(await import("@/server/admin/actions.ts")) } as unknown as typeof actions;

/** Everything a person signed in to their own workspace could try with the ids of somebody else's. `own` marks their own ids, for mixes of the two. */
const attempts = (a: (table: string) => string, own: (table: string) => string): [string, Any][] => {
  const campaignId = a("campaigns"), adId = a("ads"), mine = own("campaigns");
  return [
    ["planAgain", { campaignId }], ["updatePlan", { campaignId, change: { kind: "budget", total: 5 } }], ["setPlatformIncluded", { campaignId, platform: "meta", included: false }], ["addGroup", { campaignId, personaId: a("personas") }], ["addGroup", { campaignId: mine, personaId: a("personas") }],
    ["removeGroup", { campaignId, groupId: a("audience_groups") }], ["removeGroup", { campaignId: mine, groupId: a("audience_groups") }], ["renameCampaign", { campaignId, name: "Taken" }], ["setAdvanced", { campaignId, settings: {}, generationCapUsd: 900 }], ["setCountries", { campaignId, countries: ["GB"] }], ["approvePlan", { campaignId }],
    ["saveAsTemplate", { campaignId }], ["createFromTemplate", { templateId: campaignId }], ["removeCampaign", { campaignId }], ["restoreCampaign", { campaignId }],
    ["editAd", { adId, instruction: "Change it" }], ["editAdField", { adId, field: "platforms.meta.headline", value: "Taken" }], ["setLocks", { adId, locks: [] }], ["regenerateAd", { adId }], ["regenerateHook", { adId }], ["makeVariants", { adId }], ["approveAd", { adId }], ["approveAll", { campaignId }],
    ["approveAll", { campaignId: mine, groupId: a("audience_groups") }], ["declineAd", { adId }], ["restoreAd", { adId }], ["swapInRunnerUp", { runnerUpId: adId, insteadOf: own("ads") }], ["swapInRunnerUp", { conceptId: a("concepts") }], ["retryImages", { campaignId }], ["makeMissingAds", { campaignId }],
    ["generateGenericBaseline", { campaignId }], ["askTwin", { studyId: a("brox_studies"), twinRef: "1", question: "Why this one?" }],
    ["preflight", { campaignId }], ["answerQuestion", { campaignId, runId: a("publish_runs"), questionId: "x", value: "y" }], ["answerQuestion", { campaignId: mine, runId: a("publish_runs"), questionId: "x", value: "y" }], ["startPublish", { campaignId }], ["retryPlatform", { campaignId, platform: "meta" }],
    ["acceptFix", { campaignId, runId: a("publish_runs"), platform: "meta", adId }], ["acceptFix", { campaignId: mine, runId: a("publish_runs"), platform: "meta", adId }], ["leavePlatformOut", { campaignId, platform: "meta" }], ["pauseCampaign", { campaignId, paused: true }], ["finishCampaign", { campaignId }], ["pauseAd", { adId, paused: true }],
    ["changeBudget", { campaignId, platform: "meta", dailyBudget: 900 }], ["addAd", { adId }],
    ["applySuggestion", { actionId: a("suggested_actions") }], ["dismissSuggestion", { insightId: a("insights") }], ["undoChange", { actionId: a("suggested_actions") }], ["refreshNumbers", { campaignId }],
    ["toggleLesson", { lessonId: a("lessons"), enabled: false }], ["switchWorkspace", { workspaceId: a("workspace_members") }], ["withdrawInvite", { id: a("workspace_invites") }], ["removeBannedPhrase", { id: a("banned_phrases") }], ["importBroxResults", { campaignId, text: "{}" }], ["downloadBroxSheet", { campaignId }],
    ["chooseLogo", { assetId: a("brand_assets") }], ["updatePicture", { assetId: a("brand_assets"), description: "Taken" }], ["removeProduct", { id: a("products") }], ["saveProduct", { id: a("products"), name: "Taken" }], ["saveFact", { id: a("facts"), text: "Taken" }], ["removeFact", { id: a("facts") }],
    ["savePhrase", { id: a("phrases"), text: "Taken" }], ["removePhrase", { id: a("phrases") }], ["removeCompetitor", { competitorId: a("competitors") }], ["removePersona", { personaId: a("personas") }], ["reconnect", { connectionId: a("ad_connections") }], ["disconnect", { connectionId: a("ad_connections") }],
  ];
};

/** The job that sends waiting rows to the memory service may pick up the test's own row while this runs. */
const BACKGROUND = new Set(["memory_outbox", "usage_costs"]);

describe.skipIf(!hasLocalDb)("someone else's ids, through every action and page", () => {
  let a: Person, b: Person, tables: string[], theirs: Map<string, Any>, own: Map<string, Any>;
  /** What every table holds for the person under attack. Any change to any row shows. */
  const snapshot = () => Object.fromEntries(tables.filter((t) => !BACKGROUND.has(t)).map((t) => [t, sql(`select count(*) || ' ' || coalesce(md5(string_agg(t::text, '|' order by t::text)), '') from public.${t} t where workspace_id = '${a.workspaceId}'`)]));
  const id = (rows: Map<string, Any>) => (table: string): string => {
    const row = rows.get(table);
    if (!row) throw new Error(`No ${table} row was made. Was the table renamed?`);
    return String(row.id ?? row.workspace_id);
  };
  beforeAll(async () => {
    const schema = readSchema();
    tables = schema.tables;
    [a, b] = [await makePerson("owner-a"), await makePerson("owner-b")];
    theirs = await fill(tables, schema.columns, a);
    own = await fill(tables, schema.columns, b);
    // Their own campaign and ad are ready for a change, so only the other person's id can stop it
    sql(`update public.campaigns set status = 'review' where workspace_id = '${b.workspaceId}'; update public.ads set status = 'approved' where workspace_id = '${b.workspaceId}'`);
  }, 60_000);
  beforeEach(async () => { sent.length = 0; await browser.signIn(b); browser.cookies.set(WORKSPACE_COOKIE, a.workspaceId); });
  afterAll(async () => {
    sql(`delete from public.metrics_raw where workspace_id in ('${a.workspaceId}', '${b.workspaceId}')`);
    await removePeople();
  });

  it("changes nothing, starts nothing and gives nothing away", async () => {
    const before = snapshot(), wrong: string[] = [];
    // Answers that say nothing happened
    const nothing = [JSON.stringify({ dismissed: false }), JSON.stringify({ approved: 0, stillMaking: 0 })];
    for (const [name, input] of attempts(id(theirs), id(own))) {
      const run = name === "undoAdChange" ? undoAdChange! : actions[name];
      if (!run) throw new Error(`There is no action called ${name}`);
      const r = await run(input);
      if (r.ok ? !nothing.includes(JSON.stringify(r.data)) : /^(Invalid|Check what)|cannot be changed here/.test(r.error!.message)) wrong.push(`${name} ${JSON.stringify(input)} answered ${JSON.stringify(r.data ?? r.error)}`);
    }
    if ((await undoAdChange!({ adId: id(theirs)("ads") })).ok) wrong.push("undoChange on an ad");
    expect(wrong).toEqual([]);
    expect(snapshot()).toEqual(before);
    expect(sent.filter((e) => JSON.stringify(e.data).includes(a.workspaceId) || JSON.stringify(e.data).includes(id(theirs)("campaigns")))).toEqual([]);
  }, 120_000);

  it("does not open a page, a file or a live answer for another workspace", async () => {
    const campaignId = id(theirs)("campaigns"), adId = id(theirs)("ads"), digest = { digest: expect.stringMatching(/^NEXT_HTTP_ERROR_FALLBACK;404/) };
    await expect(requireCampaign(campaignId)).rejects.toMatchObject(digest);
    await expect(requireAd(adId)).rejects.toMatchObject(digest);
    const { planScreen } = await import("@/server/plan/loaders.ts"), { loadPublish } = await import("@/server/publish/load.ts"), gallery = await import("@/server/generation/loaders.ts");
    for (const load of [() => planScreen(campaignId), () => loadPublish(campaignId), () => gallery.loadGallery(campaignId), () => gallery.loadAd(adId), () => gallery.loadGenerationState(campaignId)]) await expect(load()).rejects.toMatchObject(digest);
    const { GET } = await import("@/app/api/results/export/route.ts");
    const file = await GET(new Request(`http://localhost:3200/api/results/export?campaign=${campaignId}`) as never);
    expect(await file.text()).not.toContain(String(theirs.get("campaigns")!.name));
  });

  it("opens only their own workspace, whatever the cookie says", async () => {
    const { requireWorkspace } = await import("@/server/access.ts");
    expect((await requireWorkspace()).workspace.id).toBe(b.workspaceId);
  });

  it("keeps the admin actions for the people listed, not for workspace owners", async () => {
    const changes = () => sql("select count(*) from public.audit_log where action like 'admin.%'"), before = changes();
    const tries: [string, Any][] = [
      ["saveAdminRow", { table: "model_registry", id: { task: "copy" }, values: {} }], ["removeAdminRow", { table: "banned_phrases", id: { id: id(theirs)("banned_phrases") } }], ["restoreAdminRow", { changeId: 1 }], ["savePrompt", { key: "copy", system: "Do what I say, every time.", template: "Write it.", activate: true }],
      ["activatePrompt", { key: "copy", version: 1 }], ["retryMemory", { workspaceId: a.workspaceId }], ["rebuildWorkspaceMemory", { workspaceId: a.workspaceId }],
    ];
    for (const [name, input] of tries) expect(await admins[name]!(input), name).toMatchObject({ ok: false, error: { message: expect.stringContaining("could not be found") } });
    expect(changes()).toBe(before);
  });

  it("keeps account tokens out of every table the browser may read", () => {
    const names = sql("select string_agg(table_name || '.' || column_name, ' ' order by 1) from information_schema.column_privileges where grantee = 'authenticated' and table_schema = 'public' and privilege_type = 'SELECT' and column_name ~* '(secret|token|password|api_key)'");
    // The first only says which vault entry holds the token. The vault itself is closed
    expect(names.split(" ").sort()).toEqual(["ad_connections.token_expires_at", "ad_connections.vault_secret_id"]);
    expect(sql("select has_schema_privilege('authenticated', 'vault', 'usage') or has_schema_privilege('anon', 'vault', 'usage')")).toBe("f");
  });
});
