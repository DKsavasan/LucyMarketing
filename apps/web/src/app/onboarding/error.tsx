"use client";
import { PageError } from "@/components/page-error.tsx";

export default function OnboardingError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="flex-1 px-5 py-16 md:px-12"><PageError {...props} /></main>;
}
