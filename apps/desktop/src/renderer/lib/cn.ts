import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// The class-name helper the vendored shadcn components use (shadcn's `cn`), for the agent surface's Tailwind
// utilities (specs/design-tokens.spec.ts, TAILWIND_FENCE): `clsx` joins the classes, and tailwind-merge drops
// a prefixed utility a later one overrides (`tw:px-2 tw:px-4` is `tw:px-4`). A word without the prefix is not
// a Tailwind class here, so frost's own classes pass through untouched.

/** `TAILWIND_FENCE.prefix` (a test holds the two together; the spec stays out of the renderer bundle). */
export const CN_PREFIX = 'tw';

const merge = extendTailwindMerge({ prefix: CN_PREFIX });

export function cn(...inputs: ClassValue[]): string {
  return merge(clsx(inputs));
}

/** The defaults already form one conflict-free set. Initialize the utility
 * resolver only when a caller provides additional classes. */
export function withOverrides(defaults: string, overrides?: string): string {
  return overrides ? cn(defaults, overrides) : defaults;
}
