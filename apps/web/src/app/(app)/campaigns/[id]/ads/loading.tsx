import { Lineup, Skeleton } from "@marketone/ui";

export default function Loading() {
  return (
    <div className="flex flex-col gap-10">
      <div className="flex flex-col gap-3"><Skeleton className="h-9 w-56" /><Skeleton className="h-5 w-80 max-w-full" /></div>
      <Lineup mode="loading" height={240} label="Loading your ads" />
    </div>
  );
}
