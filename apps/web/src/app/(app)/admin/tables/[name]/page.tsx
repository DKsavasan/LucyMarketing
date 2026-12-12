import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TableEditor } from "@/components/admin/table-editor.tsx";
import { adminTable } from "@/server/admin/loaders.ts";

export const metadata: Metadata = { title: "Admin" };
export default async function AdminTablePage({ params }: { params: Promise<{ name: string }> }) {
  const view = await adminTable((await params).name);
  if (!view) notFound();
  // The schema comes from zod with a method on it, and only plain data may go to the browser
  return <TableEditor key={view.name} view={{ ...view, schema: JSON.parse(JSON.stringify(view.schema)) as Record<string, unknown> }} />;
}
