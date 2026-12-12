import { createIntegrations, type Integrations } from "@marketone/integrations";
import { createDeps } from "@/server/deps.ts";
import { answers } from "./answers.ts";

const made = new Map<string, Promise<Integrations>>();
/** Every paid service replaced by its double, with scripted model answers. */
export function integrationsFor(workspaceId: string): Promise<Integrations> {
  let one = made.get(workspaceId);
  if (!one) made.set(workspaceId, (one = Promise.resolve(createIntegrations({ doubles: true } as Parameters<typeof createIntegrations>[0], createDeps(workspaceId), { llm: { overrides: answers } }))));
  return one;
}
