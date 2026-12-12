import type { Metadata } from "next";
import { Costs } from "@/components/admin/costs.tsx";
import { adminUsage } from "@/server/admin/loaders.ts";

export const metadata: Metadata = { title: "Costs" };
export default async function AdminCostsPage({ searchParams }: { searchParams: Promise<{ days?: string | string[] }> }) { return <Costs usage={await adminUsage(Number((await searchParams).days) || 30)} />; }
