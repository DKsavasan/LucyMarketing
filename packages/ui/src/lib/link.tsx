import type { AnchorHTMLAttributes, ComponentType, ReactNode } from "react";

export type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { href: string; children?: ReactNode };

/** Any router's link: pass Next's Link, or leave it out for a plain anchor. */
export type LinkComponent = ComponentType<LinkProps>;

export const PlainLink: LinkComponent = (props) => <a {...props} />;
