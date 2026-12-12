import Link from "next/link";
import { Button, EmptyState } from "@marketone/ui";
import { PRODUCT_NAME } from "@/lib/product.ts";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-[720px] items-center px-5">
      <EmptyState title="This page is not here" action={<Button asChild variant="primary"><Link href="/">Go to {PRODUCT_NAME}</Link></Button>}>Check the address, or start again from the beginning.</EmptyState>
    </main>
  );
}
