import type { Metadata } from "next";
import { Jobs } from "@/components/admin/jobs.tsx";
import { adminRuns } from "@/server/admin/loaders.ts";

export const metadata: Metadata = { title: "Jobs" };
export default async function AdminJobsPage() { return <Jobs runs={await adminRuns({ days: 14 })} />; }
