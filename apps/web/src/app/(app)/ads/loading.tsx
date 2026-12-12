import { Lineup, Skeleton } from "@marketone/ui";

export default function Loading() {
  return <div className="flex flex-col gap-10"><Skeleton className="h-9 w-32" /><Lineup mode="loading" height={240} label="Loading your ads" /></div>;
}
