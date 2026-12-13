import { Skeleton } from "@marketone/ui";

export default function Loading() {
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3"><Skeleton className="h-9 w-72 max-w-full" /><Skeleton className="h-5 w-96 max-w-full" /></div>
      <div className="grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,46fr)_minmax(0,54fr)]">
        <div className="flex justify-center rounded-sheet bg-accent-soft px-4 pb-7 pt-20 max-lg:-mx-4 max-lg:rounded-none"><Skeleton className="aspect-[4/6] w-full max-w-[372px] rounded-panel" /></div>
        <div className="flex flex-col gap-8"><Skeleton className="h-16 max-w-md" /><Skeleton className="h-24" /><Skeleton lines={5} /></div>
      </div>
    </div>
  );
}
