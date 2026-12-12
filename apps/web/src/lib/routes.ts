/** Every in-app address, so screens built separately link to each other correctly. */
export const routes = {
  signIn: "/signin", signUp: "/signup", onboarding: "/onboarding", results: "/results", campaigns: "/campaigns", newCampaign: "/campaigns/new",
  /** Sends the user to the right step for the campaign's status. */
  campaign: (id: string) => `/campaigns/${id}`,
  plan: (id: string) => `/campaigns/${id}/plan`, campaignAds: (id: string) => `/campaigns/${id}/ads`, ad: (campaignId: string, adId: string) => `/campaigns/${campaignId}/ads/${adId}`, publish: (id: string) => `/campaigns/${id}/publish`,
  campaignResults: (id: string) => `/results?campaign=${id}`, groupResults: (campaignId: string, groupId: string) => `/results?campaign=${campaignId}&group=${groupId}`, adResults: (campaignId: string, groupId: string, adId: string) => `/results?campaign=${campaignId}&group=${groupId}&ad=${adId}`,
  ads: "/ads", brand: "/brand", market: "/brand/market", buyers: "/brand/buyers", connections: "/connections", learning: "/learning", settings: "/settings", demo: "/demo", admin: "/admin",
} as const;
