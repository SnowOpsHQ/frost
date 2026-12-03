// Vendored from shadcn/ui: github.com/shadcn-ui/ui, apps/v4/registry/new-york-v4/ui/button.tsx at commit
// c1ead5c92572ce6e95dc7bb3221feaf2b3aa59a7. MIT License, Copyright (c) 2023 shadcn.
// Changed for frost (plans docs/plans/agent-surfaces.md, Decision 11, and docs/plans/agent-ai-elements.md, Decision 1;
// specs/design-tokens.spec.ts, TAILWIND_FENCE and VENDORED_CONTROL_STATES): every utility carries the `tw:` prefix
// and reads the Signal theme; `asChild` and Radix's Slot are gone (the CSP refuses what Radix injects); the
// variants are `outline`, `ghost` (no fill, muted text), `primary` (the accent's fill; a disabled one takes the
// muted fill) and `inverse` (Stop: the text colour's fill); the sizes `default`, `sm`, `xs`, `icon`, `icon-sm` and
// `round` (Send and Stop) are kept or added; focus shows as a 2px accent outline, not a ring (a box-shadow forced
// colours drop); a disabled button dims its text (GrayText text and edge under forced colours) instead of fading to
// half; the label wraps (no `whitespace-nowrap`, no fixed height, no `shrink-0`); no shadow, svg rules or
// `aria-invalid` states; no `style` prop. A ref passes through (React 19), so Base UI can render a trigger as it.
import type { ComponentProps } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';

const buttonVariants = cva(
  'tw:inline-flex tw:max-w-full tw:items-center tw:justify-center tw:gap-2 tw:rounded-md tw:border tw:text-sm tw:font-medium tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-primary tw:disabled:pointer-events-none tw:disabled:text-disabled tw:forced-colors:disabled:text-graytext tw:forced-colors:disabled:border-graytext',
  {
    variants: {
      variant: {
        outline: 'tw:border-border tw:bg-background tw:text-foreground tw:hover:bg-accent',
        ghost: 'tw:border-transparent tw:bg-transparent tw:text-muted-foreground tw:hover:bg-accent tw:hover:text-foreground tw:data-popup-open:bg-accent tw:data-popup-open:text-foreground',
        primary: 'tw:border-primary tw:bg-primary tw:text-on-primary tw:hover:border-primary-hover tw:hover:bg-primary-hover tw:disabled:border-border tw:disabled:bg-muted',
        inverse: 'tw:border-inverse tw:bg-inverse tw:text-on-inverse',
      },
      size: {
        default: 'tw:min-h-9 tw:px-4 tw:py-2',
        sm: 'tw:min-h-8 tw:gap-1.5 tw:px-3 tw:py-1.5',
        xs: 'tw:min-h-7 tw:gap-1 tw:rounded-full tw:px-2 tw:py-1 tw:text-xs',
        icon: 'tw:size-7 tw:p-0',
        'icon-sm': 'tw:size-6 tw:rounded-sm tw:p-0',
        round: 'tw:size-8 tw:rounded-full tw:p-0',
      },
    },
    defaultVariants: {
      variant: 'outline',
      size: 'default',
    },
  },
);

export type ButtonProps = Omit<ComponentProps<'button'>, 'style' | 'dangerouslySetInnerHTML'> & VariantProps<typeof buttonVariants>;

function Button({ className, variant = 'outline', size = 'default', type = 'button', ...props }: ButtonProps) {
  return <button data-slot="button" data-variant={variant} data-size={size} type={type} className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { Button, buttonVariants };
