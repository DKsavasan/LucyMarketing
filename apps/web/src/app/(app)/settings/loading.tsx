import { Skeleton } from "@marketone/ui";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col">
      <Skeleton className="h-9 w-40" />
      <div className="mt-10 grid gap-x-16 gap-y-10 lg:grid-cols-[168px_minmax(0,720px)]">
        <Skeleton lines={7} className="max-lg:hidden" />
        <div className="flex flex-col gap-14">
          <div><Skeleton className="h-8 w-full" /><Skeleton className="mt-2 h-8 w-3/4" /></div>
          {[4, 3, 4].map((n, i) => <div key={i} className="border-t border-line pt-6"><Skeleton className="h-6 w-36" /><Skeleton lines={n} className="mt-5" /></div>)}
        </div>
      </div>
    </div>
  );
}
