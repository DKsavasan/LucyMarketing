"use client";
import { useRef, useState } from "react";
import { CameraPlusIcon } from "@phosphor-icons/react/dist/ssr/CameraPlus";
import { Button, toast } from "@marketone/ui";
import { upload } from "../brand/look.tsx";

const TYPES = ["image/png", "image/jpeg", "image/webp"];

/** One press for what an ad without its product needs: the photo is saved with the brand, tied to the product, and the pictures are made again. */
export function useAddPhoto(productId: string | null, then: () => Promise<unknown>) {
  const picker = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false);
  const add = async (files: File[]) => {
    const good = files.filter((f) => TYPES.includes(f.type));
    if (!good.length) return void toast.bad("Use JPG, PNG or WebP photos.");
    setBusy(true);
    let added = 0, problem: string | null = good.length < files.length ? "Use JPG, PNG or WebP photos." : null;
    for (const file of good) { try { await upload(file, { kind: "product_photo", ...(productId ? { productId } : {}) }); added++; } catch (e) { problem = (e as Error).message; } }
    if (problem) toast.bad(problem);
    if (added) await then();
    setBusy(false);
  };
  return {
    busy, open: () => picker.current?.click(),
    input: <input ref={picker} type="file" multiple hidden accept={TYPES.join(",")} onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) void add(files); }} />,
  };
}

export const AddPhotoButton = ({ busy, onClick, disabled }: { busy: boolean; onClick: () => void; disabled?: boolean }) => (
  <Button size="sm" loading={busy} loadingLabel="Adding your photo" disabled={disabled} icon={<CameraPlusIcon weight="bold" className="size-4" />} onClick={onClick}>Add a photo</Button>
);
