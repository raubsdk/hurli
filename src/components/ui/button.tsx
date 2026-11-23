import type { ComponentProps } from "react";
import { Button as ButtonPrimitive } from "react-aria-components";

// shadcn's React Aria ghost button, styled with Hurli's existing tokens.
export function Button({ className = "", ...props }: Omit<ComponentProps<typeof ButtonPrimitive>, "className"> & { className?: string }) {
  return <ButtonPrimitive data-slot="button" className={`file-tree-button ${className}`} {...props} />;
}
