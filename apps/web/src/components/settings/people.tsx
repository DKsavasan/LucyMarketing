"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { DotsThreeIcon } from "@phosphor-icons/react/dist/ssr/DotsThree";
import { Avatar, Badge, Button, Dialog, Field, IconButton, Input, Menu, Select, toast, type MenuEntry } from "@marketone/ui";
import type { Role } from "@/server/contract.ts";
import { changeMemberRole, invitePerson, removeMember, withdrawInvite } from "@/server/settings/actions.ts";
import type { SettingsScreen } from "@/server/settings/loaders.ts";
import { routes } from "@/lib/routes.ts";
import { Group } from "./group.tsx";
import { useSave } from "./use-save.ts";

type Member = SettingsScreen["members"][number];
const ROLES: { value: Role; label: string; description: string }[] = [
  { value: "owner", label: "Owner", description: "Everything, including deleting the workspace" }, { value: "admin", label: "Admin", description: "Limits, people and accounts" },
  { value: "editor", label: "Editor", description: "Plans, makes and publishes ads" }, { value: "viewer", label: "Viewer", description: "Looks, changes nothing" },
];
const word = (r: string) => ROLES.find((x) => x.value === r)?.label ?? r;

export function People({ view }: { view: SettingsScreen }) {
  const { save } = useSave(), router = useRouter(), [leaving, setLeaving] = useState<Member | null>(null), [busy, setBusy] = useState(false);
  const { members, invites, can } = view;
  const remove = async () => {
    if (!leaving) return;
    setBusy(true);
    const r = await save(() => removeMember({ userId: leaving.userId }), { done: leaving.isYou ? "You left the workspace" : `${leaving.name ?? leaving.email} is out of this workspace` });
    setBusy(false);
    if (!r.ok) return;
    setLeaving(null);
    if (r.data.left) router.push(routes.results);
  };
  return (
    <Group id="people" title="People">
      <ul className="border-b border-line">
        {members.map((m) => {
          const menu: MenuEntry[] = m.canRemove ? [{ label: m.isYou ? "Leave this workspace" : "Remove from this workspace", danger: true, onSelect: () => setLeaving(m) }] : [];
          return (
            <li key={m.userId} className="flex items-center gap-3 border-t border-line py-3">
              <Avatar name={m.name ?? m.email} size={32} />
              <div className="min-w-0 flex-1"><p className="truncate font-[580]">{m.name ?? m.email}{m.isYou && <span className="font-[430] text-ink-2"> (you)</span>}</p>{m.name && <p className="type-note truncate text-ink-2">{m.email}</p>}</div>
              {m.canChange ? <Select look="quiet" align="end" aria-label={`What ${m.name ?? m.email} may do`} value={m.role} options={ROLES.filter((r) => r.value !== "owner" || view.role === "owner")} onChange={(role) => void save(() => changeMemberRole({ userId: m.userId, role }), { done: `${m.name ?? m.email} is now ${word(role).toLowerCase()}` })} /> : <span className="px-2 text-ink-2">{word(m.role)}</span>}
              {menu.length > 0 ? <Menu align="end" items={menu} trigger={<IconButton label={`More for ${m.name ?? m.email}`}><DotsThreeIcon weight="bold" /></IconButton>} /> : <span className="w-2" />}
            </li>
          );
        })}
        {invites.map((v) => (
          <li key={v.id} className="flex items-center gap-3 border-t border-line py-3">
            <span aria-hidden className="size-8 shrink-0 rounded-full border-[1.5px] border-dashed border-edge" />
            <div className="min-w-0 flex-1"><p className="truncate">{v.email}</p><p className="type-note text-ink-2">Invited as {word(v.role ?? "viewer").toLowerCase()}</p></div>
            <Badge tone={v.state === "expired" ? "warn" : "neutral"} shape>{v.state === "expired" ? "Link ran out" : "Not joined yet"}</Badge>
            <Button size="sm" variant="ghost" onClick={() => void save(() => withdrawInvite({ id: v.id }), { done: "Invite withdrawn" })}>Withdraw</Button>
          </li>
        ))}
      </ul>
      {can.manage && <Invite emailReady={view.emailReady} />}
      <Dialog open={leaving !== null} onOpenChange={(o) => !o && setLeaving(null)} size="sm" title={leaving?.isYou ? "Leave this workspace?" : `Remove ${leaving?.name ?? leaving?.email ?? ""}?`} description={leaving?.isYou ? "You lose access right away. Someone has to invite you to come back." : "They lose access right away. Everything they made stays."}
        footer={<><Button onClick={() => setLeaving(null)}>Cancel</Button><Button variant="danger" loading={busy} onClick={() => void remove()}>{leaving?.isYou ? "Leave" : "Remove"}</Button></>} />
    </Group>
  );
}

function Invite({ emailReady }: { emailReady: boolean }) {
  const { busy, save } = useSave(), [email, setEmail] = useState(""), [role, setRole] = useState<"admin" | "editor" | "viewer">("editor"), [error, setError] = useState<string | null>(null), [link, setLink] = useState<{ email: string; url: string } | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const to = email.trim(), r = await save(() => invitePerson({ email: to, role }), { quiet: true });
    if (!r.ok) { setError(r.message); return; }
    setEmail(""); setError(null);
    if (r.data.link && !r.data.emailed) setLink({ email: to, url: r.data.link });
    else toast.good(r.data.kind === "added" ? `${to} can open this workspace now` : `Invite sent to ${to}`, { id: "settings" });
  };
  const copy = async () => { if (!link) return; try { await navigator.clipboard.writeText(link.url); toast.good("Link copied", { id: "settings" }); } catch { toast.bad("The link could not be copied. Select it and copy it by hand.", { id: "settings" }); } };
  return (
    <>
      <form onSubmit={(e) => void submit(e)} className="mt-5 flex flex-wrap items-start gap-2">
        <Field label="Email of the person to invite" hideLabel error={error ?? undefined} className="min-w-full flex-1 sm:min-w-52"><Input type="email" value={email} placeholder="name@company.com" autoComplete="off" onChange={(e) => { setEmail(e.target.value); setError(null); }} /></Field>
        <Select aria-label="What they may do" className="flex-1 sm:w-32 sm:flex-none" value={role} onChange={setRole} options={ROLES.filter((r) => r.value !== "owner") as { value: "admin" | "editor" | "viewer"; label: string; description: string }[]} />
        <Button type="submit" loading={busy} loadingLabel="Inviting" disabled={!email.trim()}>Invite</Button>
      </form>
      {link && (
        <div className="mt-4 rounded-panel bg-accent-soft p-4">
          <p className="font-[580]">Send this link to {link.email}</p>
          <p className="type-note mt-0.5 text-ink-2">{emailReady ? "The email could not be sent." : "Email is not set up, so nothing was sent."} The link works once, only for that address, and is not shown again.</p>
          <div className="mt-3 flex gap-2"><Input readOnly value={link.url} aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} className="flex-1" /><Button onClick={() => void copy()}>Copy</Button></div>
        </div>
      )}
    </>
  );
}
