import type { TwinPlan } from "./types.ts";

/**
 * The fixed material every panel is built from. Nothing here knows about a brand, an industry or a campaign.
 * Shares are dealt from decks, so any run of 20 people holds the same spread of attitudes and a panel can never agree by design.
 */
export const PANEL_MIN = 30;
export const PANEL_MAX = 50;

export const STANCES: TwinPlan["stance"][] = [
  ...Array<TwinPlan["stance"]>(3).fill("looking_now"), ...Array<TwinPlan["stance"]>(6).fill("open"), ...Array<TwinPlan["stance"]>(5).fill("happy_with_current"),
  ...Array<TwinPlan["stance"]>(4).fill("not_interested"), ...Array<TwinPlan["stance"]>(2).fill("put_off"),
];
export const SCEPTICISM = [1, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5];
export const PRICE_SENSITIVITY = [1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5];
/** How likely a person is to share each interest of the audience they were picked for. */
export const INTEREST_SHARE: Record<TwinPlan["stance"], number> = { looking_now: 0.9, open: 0.75, happy_with_current: 0.7, not_interested: 0.35, put_off: 0.55 };

export const MONEY = [
  "nothing left by the end of the month", "tight since a bill nobody expected", "paying off a debt, slowly", "careful, with a little put aside", "fine as long as nothing breaks",
  "steady, plans bigger buys weeks ahead", "comfortable, hates feeling overcharged", "comfortable, spends without thinking on small things", "well off, still compares prices", "income changes every month",
];

export const LIFE_EVENTS = [
  "moved home in the last two months", "started a new job and is still proving themselves", "had their hours cut", "a long commute has just got longer", "the car needs a repair they keep putting off",
  "a close friend moved away", "looks after a parent a few evenings a week", "a relative is staying on the sofa", "just ended a long relationship", "met someone new this spring",
  "a child, niece or nephew is about to change school", "studying for an exam next to work", "saving for a trip that keeps moving back", "the neighbours are renovating and nobody sleeps well", "training for a run they already regret signing up for",
  "got a pet that chews everything", "changed shifts and eats at odd hours", "trying to spend less time on the phone", "planning a family party on a small budget", "lost a delivery and is still waiting for the refund",
  "a subscription charged them twice last month", "just paid off a loan", "took up an old hobby again", "quit a hobby and has the gear to sell", "bad back, sits a lot",
  "the phone screen is cracked and will stay cracked", "sharing a flat with people who never clean", "living alone for the first time", "back to work after a long break", "the heating bill doubled",
  "volunteers at weekends and is always tired on Monday", "a colleague talks them into things", "runs a small side job in the evenings", "broke a habit in January and it stuck", "broke a habit in January and it did not stick",
  "waiting for news about a flat", "has a wedding to go to and nothing to wear", "the kitchen is half finished", "is the one who books everything for their friends", "argued with customer service this week",
  "won a small prize and does not trust it", "gets up at five", "works nights and shops at noon", "travels for work and lives out of a bag", "just got glasses and is annoyed by small print",
  "has too many apps and deleted half", "lent money to a friend", "is planning to move country, maybe", "keeps a list of every purchase", "a quiet month, nothing much going on",
];

/** The same questions for everyone, asked once. Later answers have to agree with them. */
export const BACKGROUND = [
  { key: "last_ad_buy", question: "What is the last thing you bought because of an ad, and how did that go?" },
  { key: "worst_buy", question: "What is a purchase you still regret, and why?" },
  { key: "who_you_ask", question: "Who do you ask before you spend money on something new?" },
  { key: "too_much", question: "From what price do you stop and think it over?" },
  { key: "first_check", question: "What is the first thing you check about a company you have never heard of?" },
  { key: "why_skip", question: "What makes you scroll past an ad straight away?" },
  { key: "free_hour", question: "You get one free hour tonight. What do you do with it?" },
  { key: "worry", question: "What has been on your mind most this month?" },
] as const;
export const BACKGROUND_KEYS: string[] = BACKGROUND.map((b) => b.key);
