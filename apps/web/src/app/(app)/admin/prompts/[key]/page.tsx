import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PromptEditor } from "@/components/admin/prompt-editor.tsx";
import { adminPrompt } from "@/server/admin/loaders.ts";

export const metadata: Metadata = { title: "Prompts" };
export default async function AdminPromptPage({ params }: { params: Promise<{ key: string }> }) {
  const key = decodeURIComponent((await params).key), versions = await adminPrompt(key);
  if (!versions) notFound();
  return <PromptEditor promptKey={key} versions={versions} />;
}
