"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, Dialog, toast } from "@marketone/ui";
import { removeSampleCampaigns } from "@/server/demo/actions.ts";

/** Takes all made-up campaigns away at once. Nothing a person made themselves goes with them. */
export function RemoveExamples({ count }: { count: number }) {
  const router = useRouter(), [asking, ask] = useState(false), [busy, start] = useTransition();
  const remove = () => start(async () => {
    const r = await removeSampleCampaigns({}).catch(() => null);
    if (!r?.ok) { toast.bad(r ? r.error.message : "That did not go through. Check your connection and try again."); return; }
    ask(false);
    const { plans, targets } = r.data;
    toast.show(targets > 0 ? `Examples removed. ${targets === 1 ? "One campaign has a new target" : `${targets} campaigns have new targets`}, because the old ${targets === 1 ? "one" : "ones"} came from the examples.` : plans > 0 ? "Examples removed. Your own plans no longer use their numbers." : "Examples removed");
    router.refresh();
  });
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => ask(true)}>Remove examples</Button>
      <Dialog open={asking} onOpenChange={(o) => !busy && ask(o)} size="sm" title={count === 1 ? "Remove the example campaign?" : `Remove all ${count} example campaigns?`}
        description={`${count === 1 ? "Its" : "Their"} ads, results and what Lucy learned from ${count === 1 ? "it" : "them"} go too. Campaigns you made yourself stay. This cannot be undone.`}
        footer={<><Button disabled={busy} onClick={() => ask(false)}>Keep {count === 1 ? "it" : "them"}</Button><Button variant="danger" loading={busy} onClick={remove}>Remove examples</Button></>} />
    </>
  );
}
