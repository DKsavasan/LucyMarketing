import "server-only";
import type { DemoBackend } from "@marketone/connectors";
import { workspaceNow } from "./clock.ts";
import { campaignsOf, planReviews, simulateCampaign, statuses, worldFor } from "./demo/world.ts";

/** The demo ad platforms, answered from this app's own database. Holds no state, so a new one can be made for every call. */
export function createDemoBackend(): DemoBackend {
  return {
    now: workspaceNow,
    async status(workspaceId, platform, externalIds) {
      let world = await worldFor(workspaceId, { fresh: true });
      if (await planReviews(world, platform)) world = await worldFor(workspaceId, { fresh: true });
      return statuses(world, platform, externalIds, await workspaceNow(workspaceId));
    },
    async performance(workspaceId, platform, req) {
      const [first, now] = await Promise.all([worldFor(workspaceId, { externalIds: req.externalIds }), workspaceNow(workspaceId)]);
      // Ads that were switched on but never asked about since have no review yet
      const world = (await planReviews(first, platform)) ? await worldFor(workspaceId, { fresh: true }) : first;
      const sims = await Promise.all(campaignsOf(world, platform, req).map((id) => simulateCampaign(world, id, now, [platform])));
      return sims.flatMap((s) => s?.sim.performance(req, { platform }) ?? []);
    },
  };
}
