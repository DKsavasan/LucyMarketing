"use client";
import Link from "next/link";
import { DataTable } from "@marketone/ui";
import type { PromptSummary } from "@/server/admin/prompts.ts";
import { adminRoutes, at, label } from "./words.ts";

export function PromptList({ prompts }: { prompts: PromptSummary[] }) {
  return (
    <div className="flex flex-col gap-6">
      <div><h1 className="type-title">Prompts</h1><p className="mt-1.5 text-ink-2">What each model is told. Saving always makes a new version, so you can go back.</p></div>
      <DataTable label="Prompts" rows={prompts} rowKey={(p) => p.key} rowHref={(p) => adminRoutes.prompt(p.key)} Link={Link} columns={[
        { key: "name", header: "Prompt", value: (p) => label(p.key) }, { key: "task", header: "Done by", align: "left", value: (p) => label(p.task) },
        { key: "version", header: "In use", value: (p) => p.activeVersion, render: (p) => (p.activeVersion ? `Version ${p.activeVersion}` : "None") }, { key: "versions", header: "Versions", value: (p) => p.versions }, { key: "updated", header: "Last saved", value: (p) => p.updatedAt, render: (p) => at(p.updatedAt) },
      ]} />
    </div>
  );
}
