import { Lineup, Skeleton } from "@marketone/ui";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading your results">
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-6"><Skeleton className="h-6 w-36" /><Skeleton className="h-10 w-24 sm:w-40" /></div>
        <div className="flex justify-between gap-6"><Skeleton className="h-10 w-72" /><Skeleton className="h-10 w-64 max-md:hidden" /></div>
      </div>
      <div className="mt-9 flex max-w-[680px] flex-col gap-3 md:mt-12"><Skeleton className="h-9 w-full md:h-10" /><Skeleton className="h-9 w-[92%] md:h-10" /><Skeleton className="h-9 w-[64%] md:h-10" /><Skeleton className="mt-2 h-4 w-72" /></div>
      <Lineup mode="loading" height={170} className="mt-14" />
    </div>
  );
}
