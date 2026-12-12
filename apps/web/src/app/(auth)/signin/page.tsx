import type { Metadata } from "next";
import { AuthForm } from "@/components/auth/auth-form.tsx";
import { safeNext } from "@/lib/paths.ts";
import { googleEnabled } from "@/server/auth.ts";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string | string[]; problem?: string | string[] }> }) {
  const { next, problem } = await searchParams;
  return <AuthForm mode="signin" next={safeNext([next].flat()[0])} problem={[problem].flat()[0]} google={await googleEnabled()} />;
}
