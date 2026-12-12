import { Lineup, Skeleton } from "@marketone/ui";

export default function Loading() {
  return (
    <div className="flex flex-col gap-12" role="status" aria-label="Loading your results">
      <div className="flex justify-between gap-6"><Skeleton className="h-8 w-40" /><Skeleton className="h-9 w-72 max-md:hidden" /></div>
      <div className="flex max-w-[640px] flex-col gap-3.5"><Skeleton className="h-4 w-36" /><Skeleton className="mt-1 h-10 w-full" /><Skeleton className="h-10 w-[88%]" /><Skeleton className="h-10 w-[46%]" /></div>
      <Lineup mode="loading" height={150} />
    </div>
  );
}
