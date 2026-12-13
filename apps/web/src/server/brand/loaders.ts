import "server-only";
import { PLATFORMS, type Goal, type OnboardingAnswers } from "@marketone/core";
import type { Row } from "@marketone/core/db";
import { requireWorkspace } from "@/server/access.ts";
import { must, ok, serviceDb } from "@/server/db.ts";
import { budgetRanges, categoryRows, goalRows, type BudgetRange } from "./budgets.ts";
import { answersOf } from "./context.ts";
import { positioningOf, wholeCard } from "./corrections.ts";
import { connectionCards, isPlatform, setupGuide, type ConnectionCard, type SetupGuide } from "./connections.ts";
import { onboardingOf } from "./onboarding.ts";
import { industries } from "./read-brand.ts";
import { recommendPlatforms, type Recommendation } from "./recommend.ts";
import { brandView, buyersView, marketView, type BrandView, type BuyersView, type MarketView } from "./view.ts";

/** What each screen loads. The person's access is checked here, and everything returned is safe to send to the browser. */
export interface Screen<T> { canEdit: boolean; view: T | null }

async function forBrand<T>(load: (brand: Row<"brands">) => Promise<T>): Promise<Screen<T>> {
  const { brand, role } = await requireWorkspace();
  return { canEdit: role !== "viewer", view: brand ? await load(brand) : null };
}
/** Null while no website has been added yet. */
export const loadBrandCard = (): Promise<Screen<BrandView>> => forBrand(brandView);
export const loadMarket = (): Promise<Screen<MarketView>> => forBrand(marketView);
export const loadBuyers = (): Promise<Screen<BuyersView>> => forBrand(buyersView);

/** Choices for the industry line on the brand card. */
export async function loadIndustries(): Promise<{ key: string; label: string }[]> {
  await requireWorkspace();
  return (await industries()).map(({ key, label }) => ({ key, label }));
}

export type OnboardingStep = "website" | "card" | "questions" | "setup" | "connect" | "first_campaign" | "done";
export interface Choice<T> { value: T; label: string; detail: string | null }
/** `answer` is what was saved. `suggested` is what the website points to, to preselect until there is an answer. */
interface Question<A, O = null> { why: string; answer: A | null; suggested: A | null; options: O }
export interface Questions {
  win: Question<Goal, Choice<Goal>[]>; locations: Question<NonNullable<OnboardingAnswers["locations"]>>; monthlyBudget: Question<NonNullable<OnboardingAnswers["monthlyBudget"]>, BudgetRange[]>;
  has: Question<NonNullable<OnboardingAnswers["has"]>>; specialCategories: Question<string[], Choice<string>[]>;
}
export interface OnboardingState { step: OnboardingStep; done: Record<Exclude<OnboardingStep, "done">, boolean>; canEdit: boolean; currency: string; brand: BrandView | null; questions: Questions | null; platforms: Recommendation[]; connected: number; firstCampaignId: string | null }

/** Everything the onboarding screens need, and the step to open first. Each step can be left and picked up again. */
export async function loadOnboarding(): Promise<OnboardingState> {
  const { workspace, brand, role } = await requireWorkspace();
  const db = serviceDb();
  const [connections, campaign, setup, platforms] = await Promise.all([
    db.from("ad_connections").select("platform").eq("workspace_id", workspace.id).neq("status", "disconnected").then(must),
    brand ? db.from("campaigns").select("id").eq("workspace_id", workspace.id).eq("brand_id", brand.id).eq("is_history", false).order("created_at", { ascending: false }).limit(1).maybeSingle().then(ok) : null,
    db.from("setup_progress").select("platform, done_steps, skipped").eq("workspace_id", workspace.id).then(must), recommendPlatforms(brand),
  ]);
  const saved = onboardingOf(workspace), answers = brand ? answersOf(brand) : {};
  const answered = Boolean(answers.win && answers.locations && answers.monthlyBudget && answers.has && answers.specialCategories);
  const done: OnboardingState["done"] = {
    website: Boolean(brand), card: Boolean(brand && saved.cardConfirmedAt && saved.brandId === brand.id), questions: answered, setup: connections.length > 0 || Boolean(saved.setupDoneAt) || setup.some((p) => p.done_steps.length > 0),
    connect: connections.length > 0, first_campaign: Boolean(campaign || saved.finishedAt),
  };
  const order = ["website", "card", "questions", "setup", "connect", "first_campaign"] as const;
  const step = saved.finishedAt && brand ? "done" : (order.find((s) => !done[s]) ?? "done");
  return {
    step, done, canEdit: role !== "viewer", currency: workspace.currency, brand: brand ? await brandView(brand) : null, questions: brand ? await questionsFor(workspace, brand, platforms) : null,
    platforms, connected: connections.length, firstCampaignId: campaign?.id ?? null,
  };
}

async function questionsFor(workspace: Row<"workspaces">, brand: Row<"brands">, ranked: Recommendation[]): Promise<Questions> {
  const a = answersOf(brand), card = wholeCard(brand), positioning = positioningOf(brand);
  const [goals, ranges, categories, sectors] = await Promise.all([goalRows(), budgetRanges(workspace.currency, ranked.map((r) => r.platform)), categoryRows(), industries()]);
  const category = sectors.find((s) => s.key === card.industry)?.default_special_category ?? null;
  const model = positioning?.businessModel;
  return {
    win: { why: "Every platform then looks for people likely to do exactly that.", answer: a.win ?? null, suggested: positioning?.likelyGoals[0] ?? null, options: goals.map((g) => ({ value: g.key, label: g.label, detail: g.description })) },
    locations: { why: "Your ads only show in the places you pick.", answer: a.locations ?? null, suggested: card.countries.length ? { countries: card.countries, cities: [] } : null, options: null },
    monthlyBudget: { why: "Small is fine. It decides how many platforms are worth using at once, and you set the real amount for each campaign.", answer: a.monthlyBudget ?? null, suggested: null, options: ranges },
    has: { why: "It decides which goals are open to you and what to measure.", answer: a.has ?? null, suggested: model === "app" || model === "online_shop" || model === "marketplace" || model === "local_service" ? { app: model === "app", shop: model === "online_shop" || model === "marketplace", booking: model === "local_service" } : null, options: null },
    specialCategories: { why: "These have legal rules on most platforms. We declare them on every campaign for you.", answer: a.specialCategories ?? null, suggested: category ? [category] : null, options: categories.map((c) => ({ value: c.key, label: c.label, detail: c.description })) },
  };
}

export interface ConnectionsScreen { canManage: boolean; cards: ConnectionCard[]; connected: number; needsAttention: number }
export async function loadConnections(): Promise<ConnectionsScreen> {
  const { workspace, brand, role } = await requireWorkspace();
  const cards = await connectionCards(workspace, brand);
  return { canManage: role === "owner" || role === "admin", cards, connected: cards.filter((c) => c.account).length, needsAttention: cards.filter((c) => c.state === "expired" || c.state === "error" || c.state === "expiring" || c.issues.some((i) => i.severity === "block")).length };
}

/** The checklist for one platform, with the steps that fit the answers so far. Null for a platform without a guide. */
export async function loadSetupGuide(platform: string): Promise<SetupGuide | null> {
  const { workspace, brand } = await requireWorkspace();
  return isPlatform(platform) ? setupGuide(workspace.id, brand, platform) : null;
}
export async function loadSetupGuides(): Promise<SetupGuide[]> {
  const { workspace, brand } = await requireWorkspace();
  return (await Promise.all(PLATFORMS.map((p) => setupGuide(workspace.id, brand, p)))).filter((g) => g !== null);
}
