"use client";
import { useState } from "react";
import type { Platform } from "@marketone/core";
import { Button } from "@marketone/ui";
import { SignIn } from "@/components/connections/sign-in.tsx";
import type { ConnectionCard } from "@/server/brand/connections.ts";

/** What signing in to an ad account needs, for a person who finds out here that one is missing. */
export interface Accounts { cards: ConnectionCard[]; permissions: Partial<Record<Platform, string[]>>; canManage: boolean; brandName: string }

/** Signs in to one platform without leaving the launch. The check goes on by itself once the account is there. */
export function Connect({ platform, label, accounts, disabled, onConnected }: { platform: Platform; label: string; accounts: Accounts; disabled: boolean; onConnected: () => void }) {
  const [open, setOpen] = useState(false), card = accounts.cards.find((c) => c.platform === platform);
  if (!card) return null;
  if (!accounts.canManage) return <p className="mt-3 text-ink-2">Only the owner or an admin can connect ad accounts. Ask one of them, then open this page again.</p>;
  const close = () => { setOpen(false); if (card.account) onConnected(); };
  return (
    <>
      <Button variant="primary" size="lg" className="mt-4" disabled={disabled} onClick={() => setOpen(true)}>{label}</Button>
      <SignIn card={card} permissions={accounts.permissions[platform] ?? []} brandName={accounts.brandName} open={open} onClose={close} />
    </>
  );
}
