import type { ReactNode } from "react";

/** Keeps words such as "sign-ups" in one piece in large type, where a break at the hyphen reads badly. */
export function keepWhole(text: ReactNode): ReactNode {
  if (Array.isArray(text)) return text.map((part, i) => <span key={i}>{keepWhole(part)}</span>);
  if (typeof text !== "string" || !text.includes("-")) return text;
  return text.split(/(\S+-\S+)/).map((part, i) => (i % 2 ? <span key={i} className="whitespace-nowrap">{part}</span> : part));
}
