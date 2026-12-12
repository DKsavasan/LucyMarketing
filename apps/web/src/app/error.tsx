"use client";
import { PageError } from "@/components/page-error.tsx";

export default function RootError(props: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="mx-auto flex min-h-dvh max-w-[720px] items-center px-5"><PageError {...props} /></main>;
}
