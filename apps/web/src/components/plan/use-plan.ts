"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@marketone/ui";
import type { ActionResult } from "@/server/contract.ts";
import { updatePlan } from "@/server/plan/actions.ts";
import { previewPlan, type PlanChange } from "@/server/plan/change.ts";
import type { PlanResult } from "@/server/plan/edit.ts";
import { estimateCost, type CostEstimate } from "@/server/plan/estimate.ts";
import type { PlanScreen } from "@/server/plan/screen.ts";
import type { PlanInputs, PlanState } from "@/server/plan/types.ts";

export type LoadedPlan = NonNullable<PlanScreen["plan"]>;
export type Saved = { ok: true } | { ok: false; message: string };
export interface PlanEditor {
  campaignId: string;
  /** The plan as it stands on screen: what is saved, what is on its way to being saved, and what is being dragged right now. */
  view: PlanState; inputs: PlanInputs; cost: CostEstimate; saving: boolean;
  /** Shows a change without saving it. Null goes back. */
  preview: (change: PlanChange | null) => void;
  /** Shows a change at once and saves it. `quiet` leaves the message to the caller. */
  commit: (change: PlanChange, o?: { quiet?: boolean }) => Promise<Saved>;
  /** Any other action that answers with a new plan. */
  run: (act: () => Promise<ActionResult<PlanResult>>) => Promise<Saved>;
}

const work = (state: PlanState, change: PlanChange, inputs: PlanInputs): PlanState => {
  try {
    const next = previewPlan(state, change, inputs);
    return next.plan.platforms.length && next.plan.groups.length ? next : state;
  } catch { return state; }
};
const OFFLINE = "That was not saved. Check your connection and try again.";

export function usePlan(campaignId: string, plan: LoadedPlan): PlanEditor {
  const { inputs, costInputs } = plan;
  const [saved, setSaved] = useState(plan.state);
  const [waiting, setWaiting] = useState<PlanChange[]>([]);
  const [draft, setDraft] = useState<PlanChange | null>(null);
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const busy = useRef(0);

  // The page was read again: someone else changed the plan, or an account was connected
  useEffect(() => { if (busy.current === 0) setSaved(plan.state); }, [plan.state]);

  const base = useMemo(() => waiting.reduce((state, change) => work(state, change, inputs), saved), [saved, waiting, inputs]);
  const view = useMemo(() => (draft ? work(base, draft, inputs) : base), [base, draft, inputs]);

  const send = useCallback((change: PlanChange, act: () => Promise<ActionResult<PlanResult>>, quiet?: boolean): Promise<Saved> => {
    setDraft(null);
    setWaiting((list) => [...list, change]);
    busy.current++;
    // One at a time, so two quick changes never overwrite each other
    const answer = line.current.then(async (): Promise<Saved> => {
      let result: ActionResult<PlanResult>;
      try { result = await act(); } catch { result = { ok: false, error: { message: OFFLINE } }; }
      busy.current--;
      setWaiting((list) => list.filter((c) => c !== change));
      if (result.ok) { setSaved(result.data.state); return { ok: true }; }
      if (!quiet) toast.bad(result.error.message, { id: "plan-change" });
      return { ok: false, message: result.error.message };
    });
    line.current = answer;
    return answer;
  }, []);

  const cost = useMemo(() => {
    const size = costInputs.bySize[view.plan.size];
    return estimateCost({ plan: view.plan, prices: costInputs.prices, monthLeftUsd: costInputs.monthLeftUsd, work: size.work, campaignCapUsd: size.campaignCapUsd });
  }, [view, costInputs]);

  return {
    campaignId, view, inputs, cost, saving: waiting.length > 0, preview: setDraft,
    commit: useCallback((change, o) => send(change, () => updatePlan({ campaignId, change }), o?.quiet), [send, campaignId]),
    run: useCallback((act) => send({}, act), [send]),
  };
}
