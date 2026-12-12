import { Skeleton } from "@marketone/ui";

/** The shape of the page that is coming: one sentence, then ideas standing in a row. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="flex flex-1 flex-col">
      <Skeleton className="h-5 w-64" />
      <div className="mt-3 min-h-[118px] border-b-2 border-ink pt-2"><Skeleton className="h-10 w-3/5 max-w-full" /></div>
      <div className="mt-16 flex items-end gap-4 border-b-2 border-ink md:mt-28">
        {["h-44 w-36", "h-52 w-28", "h-36 w-36", "h-44 w-36 max-md:hidden", "h-36 w-36 max-md:hidden"].map((shape, i) => <Skeleton key={i} className={`${shape} rounded-media rounded-b-[3px]`} />)}
      </div>
    </div>
  );
}
