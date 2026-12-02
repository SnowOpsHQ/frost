// Vendored from shadcn/ui: github.com/shadcn-ui/ui, apps/v4/registry/new-york-v4/ui/card.tsx at commit
// c1ead5c92572ce6e95dc7bb3221feaf2b3aa59a7. MIT License, Copyright (c) 2023 shadcn.
// Changed for frost (plan docs/plans/agent-surfaces.md, Decision 11; specs/design-tokens.spec.ts, TAILWIND_FENCE): every
// utility carries the `tw:` prefix and reads the Signal theme (`bg-card` is `bg-background`, the border's colour is
// named: Tailwind 4's default is currentColor); sized for the agent panel's narrow column (the card's padding is
// its own, not its parts', and smaller); no shadow; the title wraps (no `leading-none`); `CardAction` and
// `CardFooter`, and the header's container query, grid and arbitrary variants, are gone; no `style` prop.
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

type DivProps = Omit<ComponentProps<'div'>, 'style' | 'dangerouslySetInnerHTML'>;

function Card({ className, ...props }: DivProps) {
  return <div data-slot="card" className={cn('tw:flex tw:flex-col tw:gap-1 tw:rounded-lg tw:border tw:border-border tw:bg-background tw:p-3 tw:text-foreground', className)} {...props} />;
}

function CardHeader({ className, ...props }: DivProps) {
  return <div data-slot="card-header" className={cn('tw:flex tw:flex-col tw:gap-0.5', className)} {...props} />;
}

function CardTitle({ className, ...props }: DivProps) {
  return <div data-slot="card-title" className={cn('tw:text-sm tw:font-semibold', className)} {...props} />;
}

function CardDescription({ className, ...props }: DivProps) {
  return <div data-slot="card-description" className={cn('tw:text-xs tw:text-muted-foreground', className)} {...props} />;
}

function CardContent({ className, ...props }: DivProps) {
  return <div data-slot="card-content" className={cn('tw:text-sm', className)} {...props} />;
}

export { Card, CardHeader, CardTitle, CardDescription, CardContent };
