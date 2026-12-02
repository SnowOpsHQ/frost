// Vendored from shadcn/ui: github.com/shadcn-ui/ui, apps/v4/registry/new-york-v4/ui/badge.tsx at commit
// c1ead5c92572ce6e95dc7bb3221feaf2b3aa59a7. MIT License, Copyright (c) 2023 shadcn.
// Changed for frost (plan docs/plans/agent-surfaces.md, Decision 11; specs/design-tokens.spec.ts, TAILWIND_FENCE): every
// utility carries the `tw:` prefix and reads the Signal theme; `asChild` and Radix's Slot are gone; the variants are
// an issue's severities (`secondary` for a notice, `warning`, `destructive` for an error: each a Signal ink on its
// soft fill, never white on a strong fill); a badge is not focusable, so its focus ring, link hovers and
// `aria-invalid` states are gone; no `overflow-hidden` or `whitespace-nowrap` (its word is drawn whole); its
// transparent border stays (the edge forced colours draw); no svg rules; no `style` prop.
import type { ComponentProps } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';

const badgeVariants = cva(
  'tw:inline-flex tw:w-fit tw:shrink-0 tw:items-center tw:justify-center tw:gap-1 tw:rounded-full tw:border tw:border-transparent tw:px-2 tw:py-0.5 tw:text-xs tw:font-medium',
  {
    variants: {
      variant: {
        secondary: 'tw:bg-muted tw:text-muted-foreground',
        warning: 'tw:bg-warn-soft tw:text-warn-ink',
        destructive: 'tw:bg-danger-soft tw:text-danger-ink',
      },
    },
    defaultVariants: {
      variant: 'secondary',
    },
  },
);

export type BadgeProps = Omit<ComponentProps<'span'>, 'style' | 'dangerouslySetInnerHTML'> & VariantProps<typeof badgeVariants>;

function Badge({ className, variant = 'secondary', ...props }: BadgeProps) {
  return <span data-slot="badge" data-variant={variant} className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
