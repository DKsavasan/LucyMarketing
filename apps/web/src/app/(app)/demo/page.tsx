import type { Metadata } from "next";
import Link from "next/link";
import { dateInZone } from "@marketone/core";
import { Button, EmptyState } from "@marketone/ui";
import { DemoScreen } from "@/components/demo/demo-screen.tsx";
import { routes } from "@/lib/routes.ts";
import { requireAdmin, requireWorkspace } from "@/server/access.ts";
import { must, serviceDb } from "@/server/db.ts";
import { loadDemo } from "@/server/demo/load.ts";

export const metadata: Metadata = { title: "Demo controls" };

export default async function DemoPage() {
  await requireAdmin();
  const { workspace } = await requireWorkspace();
  // The notes first: anything that happens while the rest loads is newer than them, so the page asks for it
  const notes = must(await serviceDb().from("progress_events").select("*").eq("workspace_id", workspace.id).eq("subject_id", workspace.id).order("id", { ascending: false }).limit(20));
  const page = await loadDemo();
  if (page.state === "unavailable") return <EmptyState title="There are no demo controls here" action={<Button asChild variant="primary"><Link href={routes.results}>Open results</Link></Button>}>{page.reason}</EmptyState>;
  const { now, timezone, clock } = page.view, start = Date.parse(now);
  // Half a day can have passed, in which case the day that is playing and the days left add up to one more than the run
  const left = clock.daysLeft > 0 ? clock.daysLeft - Math.max(0, clock.day + clock.daysLeft - clock.days) / 2 : 0;
  return <DemoScreen workspaceId={workspace.id} view={page.view} today={dateInZone(new Date(start), timezone)} lastDay={dateInZone(new Date(start + left * 86_400_000), timezone)} notes={notes} />;
}
