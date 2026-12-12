import type { Metadata } from "next";
import { PromptList } from "@/components/admin/prompt-list.tsx";
import { adminPrompts } from "@/server/admin/loaders.ts";

export const metadata: Metadata = { title: "Prompts" };
export default async function AdminPromptsPage() { return <PromptList prompts={await adminPrompts()} />; }
