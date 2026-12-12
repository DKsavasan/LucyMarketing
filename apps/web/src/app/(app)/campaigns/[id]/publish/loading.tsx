import { Skeleton } from "@marketone/ui";

/** The shape of what is coming: a title, then one line per platform. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-1 flex-col gap-9">
      <div className="flex flex-col gap-3"><Skeleton className="h-4 w-48" /><Skeleton className="h-9 w-[420px] max-w-full" /><Skeleton className="h-4 w-72 max-w-full" /></div>
      <div className="divide-y divide-line border-y border-line">
        {[0, 1, 2, 3, 4].map((i) => <div key={i} className="flex items-center gap-4 py-4"><Skeleton className="size-7" /><div className="flex flex-1 flex-col gap-2"><Skeleton className="h-4 w-32" /><Skeleton className="h-3 w-56 max-w-full" /></div><Skeleton className="h-4 w-20" /></div>)}
      </div>
    </div>
  );
}
