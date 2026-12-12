import { Skeleton } from "@marketone/ui";

export default function Loading() {
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3"><Skeleton className="h-9 w-72 max-w-full" /><Skeleton className="h-5 w-96 max-w-full" /></div>
      <div className="grid gap-12 lg:grid-cols-[340px_minmax(0,1fr)]"><Skeleton className="aspect-[1/2] w-full max-w-[340px] rounded-sheet" /><div className="flex flex-col gap-6"><Skeleton className="h-24" /><Skeleton lines={6} /></div></div>
    </div>
  );
}
