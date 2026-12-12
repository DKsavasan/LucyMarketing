import { Slot } from "radix-ui";
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { cn } from "../lib/cn.ts";

export type ButtonVariant = "primary" | "quiet" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const base =
  "relative inline-flex shrink-0 select-none items-center justify-center rounded-control whitespace-nowrap font-sans transition-[background-color,border-color,color,box-shadow,transform] duration-140 active:scale-[0.985] motion-reduce:active:scale-100 disabled:cursor-not-allowed disabled:active:scale-100 aria-disabled:cursor-not-allowed";

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-on-accent shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--ink)_10%,transparent)] hover:bg-accent-hover disabled:bg-sunken disabled:text-ink-3 disabled:shadow-[inset_0_0_0_1px_var(--line)]",
  quiet:
    "bg-raised text-ink shadow-[inset_0_0_0_1px_var(--line-strong)] hover:shadow-[inset_0_0_0_1px_var(--edge)] hover:bg-ground active:bg-sunken disabled:bg-transparent disabled:text-ink-3 disabled:shadow-[inset_0_0_0_1px_var(--line)]",
  ghost: "text-ink hover:bg-[color-mix(in_oklab,var(--ink)_7%,transparent)] active:bg-[color-mix(in_oklab,var(--ink)_11%,transparent)] disabled:bg-transparent disabled:text-ink-3",
  danger:
    "bg-raised text-bad-ink shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--bad)_45%,var(--line))] hover:bg-bad-soft hover:shadow-[inset_0_0_0_1px_var(--bad)] disabled:bg-transparent disabled:text-ink-3 disabled:shadow-[inset_0_0_0_1px_var(--line)]",
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-8 gap-1.5 px-3 text-sm font-[580]",
  md: "h-10 gap-2 px-4 text-base font-[600]",
  lg: "h-12 gap-2.5 px-5.5 text-lg font-[620] tracking-[-0.005em]",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows the working mark and blocks clicks. The button keeps its width. */
  loading?: boolean;
  /** What a screen reader hears while loading. */
  loadingLabel?: string;
  icon?: ReactNode;
  iconAfter?: ReactNode;
  block?: boolean;
  /** Puts the button's look on the child element, for example a link. */
  asChild?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** Three small frames growing in turn: the working mark inside buttons. */
export function WorkingMark({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("inline-flex h-[1em] items-end gap-[0.16em]", className)}>
      {[0, 1, 2].map((i) => (
        <span key={i} className="h-full w-[0.38em] origin-bottom animate-[working_900ms_ease-in-out_infinite] rounded-[0.1em] bg-current" style={{ animationDelay: `${i * 130}ms` }} />
      ))}
    </span>
  );
}

export function Button({ variant = "quiet", size = "md", loading = false, loadingLabel = "Working", icon, iconAfter, block, asChild, className, children, disabled, type, onClick, ...rest }: ButtonProps) {
  const classes = cn(base, variants[variant], sizes[size], block && "w-full", className);
  if (asChild) {
    return <Slot.Root className={classes} {...(onClick && { onClick })} {...rest}>{icon}<Slot.Slottable>{children}</Slot.Slottable>{iconAfter}</Slot.Root>;
  }
  return (
    <button
      type={type ?? "button"}
      className={classes}
      disabled={disabled}
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      onClick={loading ? (e) => e.preventDefault() : onClick}
      {...rest}
    >
      <span className={cn("inline-flex items-center gap-[inherit]", loading && "invisible")}>
        {icon}
        {children}
        {iconAfter}
      </span>
      {loading && (
        <span className="absolute inset-0 flex items-center justify-center">
          <WorkingMark />
          <span className="sr-only">{loadingLabel}</span>
        </span>
      )}
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  /** Says what the button does. Read aloud and shown as a title. */
  label: string;
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

const squares: Record<ButtonSize, string> = { sm: "size-8 text-[17px]", md: "size-10 text-[19px]", lg: "size-12 text-[22px]" };

export function IconButton({ label, children, variant = "ghost", size = "md", loading, className, type, title, disabled, onClick, ...rest }: IconButtonProps) {
  return (
    <button
      type={type ?? "button"}
      aria-label={label}
      title={title ?? label}
      disabled={disabled}
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      onClick={loading ? (e) => e.preventDefault() : onClick}
      className={cn(base, variants[variant], squares[size], className)}
      {...rest}
    >
      {loading ? <WorkingMark className="text-[13px]" /> : children}
    </button>
  );
}
