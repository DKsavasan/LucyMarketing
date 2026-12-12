import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/auth-form.tsx";
import { safeNext } from "@/lib/paths.ts";
import { googleEnabled } from "@/server/auth.ts";

export const metadata: Metadata = { title: "Create your account" };

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  return <AuthForm mode="signup" next={safeNext([(await searchParams).next].flat()[0])} google={await googleEnabled()} />;
}
