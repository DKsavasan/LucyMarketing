import { Skeleton } from "@marketone/ui";
export default function Loading() { return <div role="status" aria-label="Loading"><Skeleton className="h-8 w-56" /><Skeleton lines={10} className="mt-8" /></div>; }
