// Vendored from shadcn/ui: github.com/shadcn-ui/ui, apps/v4/registry/new-york-v4/ui/button.tsx at commit
// c1ead5c92572ce6e95dc7bb3221feaf2b3aa59a7. MIT License, Copyright (c) 2023 shadcn.
// Changed for frost (plan docs/plans/agent-surfaces.md, Decision 11; specs/design-tokens.spec.ts, TAILWIND_FENCE and
// VENDORED_CONTROL_STATES): every utility carries the `tw:` prefix and reads the Signal theme; `asChild` and Radix's
// Slot are gone (the CSP refuses what Radix injects); only the `outline` variant and the `default` and `sm` sizes
// are kept; focus shows as a 2px accent outline, not a ring (a box-shadow forced colours drop); a disabled button
// dims its text (GrayText text and edge under forced colours) instead of fading to half; the label wraps (no
// `whitespace-nowrap`, no fixed height, no `shrink-0`); no shadow, svg rules or `aria-invalid` states; no `style` prop.
import type { ComponentProps } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';

const buttonVariants = cva(
  'tw:inline-flex tw:max-w-full tw:items-center tw:justify-center tw:gap-2 tw:rounded-md tw:border tw:text-sm tw:font-medium tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-primary tw:disabled:pointer-events-none tw:disabled:text-disabled tw:forced-colors:disabled:text-graytext tw:forced-colors:disabled:border-graytext',
  {
    variants: {
      variant: {
        outline: 'tw:border-border tw:bg-background tw:text-foreground tw:hover:bg-accent',
      },
      size: {
        default: 'tw:min-h-9 tw:px-4 tw:py-2',
        sm: 'tw:min-h-8 tw:gap-1.5 tw:px-3 tw:py-1.5',
      },
    },
    defaultVariants: {
      variant: 'outline',
      size: 'default',
    },
  },
);

export type ButtonProps = Omit<ComponentProps<'button'>, 'style' | 'dangerouslySetInnerHTML'> & VariantProps<typeof buttonVariants>;

function Button({ className, variant = 'outline', size = 'default', ...props }: ButtonProps) {
  return <button data-slot="button" data-variant={variant} data-size={size} className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { Button, buttonVariants };
