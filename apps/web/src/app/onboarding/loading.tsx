import { Lineup } from "@marketone/ui";

export default function Loading() {
  return <main className="flex flex-1 items-center justify-center px-6"><div className="w-full max-w-[460px]"><Lineup mode="loading" height={110} align="center" label="Opening your setup" /></div></main>;
}
