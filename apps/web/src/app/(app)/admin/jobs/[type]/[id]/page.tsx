import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Run } from "@/components/admin/run.tsx";
import { adminRun, adminRuns } from "@/server/admin/loaders.ts";

export const metadata: Metadata = { title: "Jobs" };
export default async function AdminRunPage({ params }: { params: Promise<{ type: string; id: string }> }) {
  const { type, id } = await params, [run, runs] = await Promise.all([adminRun(type, id), adminRuns({ days: 90 })]);
  if (!run) notFound();
  const about = runs.find((r) => r.id === id);
  return <Run run={run} name={about?.name ?? "Job"} workspace={about?.workspace ?? ""} />;
}
