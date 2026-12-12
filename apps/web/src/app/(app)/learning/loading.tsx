import { Skeleton } from "@marketone/ui";

const HEIGHTS = [92, 78, 66, 58, 44, 36, 30];

/** The shape that is coming: one sentence, and the ads that prove it standing on a line. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-col">
      <Skeleton className="h-9 w-[520px] max-w-full" />
      <Skeleton className="mt-3 h-5 w-80 max-w-full" />
      <div className="mt-12 grid gap-x-14 gap-y-12 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div>
          <Skeleton className="h-8 w-full max-w-[620px]" />
          <Skeleton className="mt-2 h-8 w-2/3 max-w-[420px]" />
          <div className="mt-8 flex h-40 items-end gap-2 border-b-2 border-ink">
            {HEIGHTS.map((h, i) => <Skeleton key={i} className="w-20 rounded-t-media rounded-b-none" style={{ height: `${h}%` }} />)}
          </div>
          <Skeleton lines={3} className="mt-14" />
        </div>
        <Skeleton className="h-72 rounded-sheet" />
      </div>
    </div>
  );
}
