import { Lineup, Skeleton } from "@marketone/ui";

export default function Loading() {
  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-5"><Skeleton className="h-4 w-60 max-w-full" /><Skeleton className="h-14 w-[34rem] max-w-full" /></div>
      <Lineup mode="loading" height={300} label="Loading your ads" />
    </div>
  );
}
