import type { Metadata } from "next";
import { Overview } from "@/components/admin/overview.tsx";
import { adminHome } from "@/server/admin/loaders.ts";

export const metadata: Metadata = { title: "Admin" };
export default async function AdminPage() { return <Overview home={await adminHome()} />; }
