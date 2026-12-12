import type { ReactNode } from "react";
import { Wordmark } from "@marketone/ui";
import { AuthHero } from "@/components/auth/auth-hero.tsx";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col lg:grid lg:grid-cols-[minmax(400px,33.5%)_1fr]">
      <header className="flex h-14 shrink-0 items-center px-5 sm:px-10 lg:hidden"><Wordmark size={21} /></header>
      <main className="flex flex-col px-5 pb-10 pt-7 max-lg:order-last sm:px-10 lg:px-12 lg:pb-12 lg:pt-12">
        <div className="max-lg:hidden"><Wordmark size={24} /></div>
        <div className="mx-auto flex w-full max-w-[400px] flex-1 flex-col lg:justify-center lg:pb-12">{children}</div>
      </main>
      <AuthHero />
    </div>
  );
}
