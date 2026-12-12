import type { Metadata } from "next";
import { SettingsView } from "@/components/settings/settings-view.tsx";
import { settingsScreen } from "@/server/settings/loaders.ts";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  return <SettingsView view={await settingsScreen()} />;
}
