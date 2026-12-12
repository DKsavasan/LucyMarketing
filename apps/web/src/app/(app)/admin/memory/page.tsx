import type { Metadata } from "next";
import { Memory } from "@/components/admin/memory.tsx";
import { adminOutbox } from "@/server/admin/loaders.ts";

export const metadata: Metadata = { title: "Memory" };
export default async function AdminMemoryPage() { return <Memory outbox={await adminOutbox()} />; }
