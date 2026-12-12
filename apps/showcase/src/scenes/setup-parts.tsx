import { useState, type ReactNode } from "react";
import { cn } from "@marketone/ui";

/** A picture that may not be there yet: until it loads, a calm surface holds its place. */
export function Photo({ src, alt = "", className, fit = "cover", at }: { src: string; alt?: string; className?: string; fit?: "cover" | "contain"; /** The part to keep when the picture is cut, such as "70% 50%" */ at?: string }) {
  const [state, setState] = useState<"waiting" | "there" | "gone">("waiting");
  return (
    <span className={cn("relative block overflow-hidden bg-white", state !== "there" && "bg-sunken", className)}>
      {state !== "gone" && <img src={src} alt={alt} onLoad={() => setState("there")} onError={() => setState("gone")} style={at ? { objectPosition: at } : undefined} className={cn("absolute inset-0 size-full transition-opacity duration-220", fit === "cover" ? "object-cover" : "object-contain", state === "there" ? "opacity-100" : "opacity-0")} />}
    </span>
  );
}
/** The last line of an onboarding page: words on the left, the one button on the right. */
export function Foot({ children, action }: { children?: ReactNode; action: ReactNode }) {
  return <footer className="mt-auto flex flex-wrap items-center justify-between gap-x-8 gap-y-4 pt-8"><div className="min-w-0 flex-1 basis-64 text-ink-2">{children}</div><div className="flex items-center gap-2 max-sm:w-full max-sm:[&>*]:flex-1">{action}</div></footer>;
}
/** The same product standing in a real room. */
export const room = (id: string): string => `media/products/${id}-room.webp`;
