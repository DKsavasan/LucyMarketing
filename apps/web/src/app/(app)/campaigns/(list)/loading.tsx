import { PageHeader, Skeleton } from "@marketone/ui";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading your campaigns" className="flex flex-1 flex-col">
      <PageHeader title="Campaigns" />
      <ul className="mt-14">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="flex h-[92px] items-end gap-5 border-b-[1.5px] border-line-strong">
            <span className="flex w-[74px] shrink-0 items-end gap-1 overflow-hidden md:w-[132px]"><Skeleton className="h-[68px] w-[38px] shrink-0 rounded-b-none" /><Skeleton className="h-[50px] w-10 shrink-0 rounded-b-none" /><Skeleton className="h-[42px] w-[42px] shrink-0 rounded-b-none" /></span>
            <span className="flex flex-1 flex-col gap-2.5 self-center"><Skeleton className="h-4 w-52 max-w-full" /><Skeleton className="h-3 w-32" /></span>
          </li>
        ))}
      </ul>
    </div>
  );
}
