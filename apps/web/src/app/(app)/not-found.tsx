import Link from "next/link";
import { Button, EmptyState } from "@marketone/ui";
import { routes } from "@/lib/routes.ts";

export default function NotFound() {
  return (
    <EmptyState title="This page is not here" action={<Button asChild variant="primary"><Link href={routes.campaigns}>See your campaigns</Link></Button>}>
      It may have been removed, or the link may belong to another workspace.
    </EmptyState>
  );
}
