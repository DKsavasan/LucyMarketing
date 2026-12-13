import type { ReactNode } from "react";
import { cn } from "@marketone/ui";

/** The step's main action, bottom right on a wide screen and pinned to the bottom on a phone, where two long ones stack with the main one on top. What is going on meanwhile sits on the left. */
export function Foot({ children, action, secondary, className }: { children?: ReactNode; action: ReactNode; secondary?: ReactNode; className?: string }) {
  return (
    <div data-action-bar className={cn("sticky bottom-0 z-20 mt-auto bg-ground pb-[max(16px,env(safe-area-inset-bottom))] pt-3 shadow-[0_-1px_0_var(--line)] md:pb-5 md:pt-4", className)}>
      <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-x-8 gap-y-2.5 px-5 md:px-12">
        <div className="min-w-0 flex-1 basis-64 max-md:basis-full max-md:empty:hidden">{children}</div>
        <div className="flex items-center gap-2 max-md:w-full max-md:flex-wrap-reverse max-md:[&>*]:grow max-md:[&>*:last-child:not(:first-child)]:grow-[999]">{secondary}{action}</div>
      </div>
    </div>
  );
}
export const Body = ({ children, className }: { children: ReactNode; className?: string }) => <main id="main" className={cn("mx-auto flex w-full max-w-[1440px] flex-1 flex-col px-5 md:px-12", className)}>{children}</main>;
