import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const merge = extendTailwindMerge<"type">({
  extend: {
    theme: { radius: ["chip", "media", "control", "panel", "sheet"], shadow: ["lift", "float"] },
    classGroups: {
      type: [{ type: ["display", "verdict", "title", "heading", "subheading", "body", "label", "note", "dense", "figure"] }],
    },
    conflictingClassGroups: { type: ["font-size", "leading", "font-weight", "tracking"] },
  },
});

/** Joins class names; later Tailwind classes win over earlier ones. */
export const cn = (...inputs: ClassValue[]) => merge(clsx(inputs));
