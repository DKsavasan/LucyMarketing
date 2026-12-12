import { Skeleton } from "@marketone/ui";

/** The shape of the page that is coming: the date, then the days standing on one line. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col">
      <Skeleton className="h-14 w-[560px] max-w-full" />
      <Skeleton className="mt-4 h-5 w-96 max-w-full" />
      <div className="mt-7 flex h-20 items-end gap-1 border-b-2 border-ink sm:gap-1.5 md:mt-9 md:h-28">
        {Array.from({ length: 14 }, (_, i) => <Skeleton key={i} className="h-[56%] flex-1 rounded-t-chip rounded-b-none" />)}
      </div>
      <div className="mt-12 flex items-center justify-between gap-6"><Skeleton className="h-7 w-56" /><Skeleton className="h-12 w-52 rounded-control" /></div>
      <Skeleton lines={5} className="mt-20 max-w-[520px]" />
    </div>
  );
}
