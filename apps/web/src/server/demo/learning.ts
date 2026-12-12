import "server-only";
import { scoreDueOutcomes } from "@/server/learning/outcomes.ts";

/** The normal learning path: scores every ad that has reached a checkpoint. */
export const scoreOutcomes = (i: { workspaceId: string; campaignId: string; now: Date }): Promise<{ scored: number }> => scoreDueOutcomes(i);
