import { Link as ReactRouterLink, type LinkProps } from "react-router-dom";
import type { AnchorHTMLAttributes, ReactNode } from "react";

type Props = Omit<LinkProps, "to"> & AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children?: ReactNode };

export default function Link({ href, ...props }: Props) {
  return <ReactRouterLink to={href} {...props} />;
}
