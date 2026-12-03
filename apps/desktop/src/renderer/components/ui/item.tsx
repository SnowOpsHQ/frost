// Vendored from shadcn/ui: github.com/shadcn-ui/ui, apps/v4/registry/new-york-v4/ui/item.tsx at commit
// c1ead5c92572ce6e95dc7bb3221feaf2b3aa59a7. MIT License, Copyright (c) 2023 shadcn.
// Changed for frost (plan docs/plans/agent-ai-elements.md, Decisions 1 and 10; specs/design-tokens.spec.ts,
// TAILWIND_FENCE): every utility carries the `tw:` prefix and reads the Signal theme; `asChild` and Radix's Slot are
// gone, and so is the separator (each row but the first draws its top border instead); an item is a list row, never
// focusable, so its focus ring, link hovers and transition are gone; the `outline` group is one bordered box of rows
// (`ItemGroup`), sized for the agent panel's narrow column; `ItemMedia` is a round mark (`ok`, `warn`) and the
// image variant is gone; a description wraps (no `line-clamp-2` or `text-balance`); the header and footer, and the
// group's arbitrary variants, are gone; no `style` prop.
import type { ComponentProps } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../../lib/cn';

type DivProps = Omit<ComponentProps<'div'>, 'style' | 'dangerouslySetInnerHTML'>;

function ItemGroup({ className, ...props }: DivProps) {
  return <div role="list" data-slot="item-group" className={cn('tw:flex tw:flex-col tw:rounded-md tw:border tw:border-border', className)} {...props} />;
}

function Item({ className, ...props }: DivProps) {
  return <div role="listitem" data-slot="item" className={cn('tw:flex tw:items-center tw:gap-2.5 tw:px-2.5 tw:py-2 tw:text-sm tw:not-first:border-t tw:not-first:border-border', className)} {...props} />;
}

const itemMediaVariants = cva('tw:flex tw:size-4.5 tw:shrink-0 tw:items-center tw:justify-center tw:rounded-full', {
  variants: {
    variant: {
      ok: 'tw:bg-ok-soft tw:text-ok-ink',
      warn: 'tw:bg-warn-soft tw:text-warn-ink',
    },
  },
  defaultVariants: {
    variant: 'ok',
  },
});

function ItemMedia({ className, variant = 'ok', ...props }: DivProps & VariantProps<typeof itemMediaVariants>) {
  return <div data-slot="item-media" data-variant={variant} className={cn(itemMediaVariants({ variant, className }))} {...props} />;
}

function ItemContent({ className, ...props }: DivProps) {
  return <div data-slot="item-content" className={cn('tw:flex tw:min-w-0 tw:flex-1 tw:flex-col tw:wrap-anywhere', className)} {...props} />;
}

function ItemTitle({ className, ...props }: DivProps) {
  return <div data-slot="item-title" className={cn('tw:text-xs tw:text-faint', className)} {...props} />;
}

function ItemDescription({ className, ...props }: DivProps) {
  return <div data-slot="item-description" className={cn('tw:text-sm tw:text-foreground', className)} {...props} />;
}

function ItemActions({ className, ...props }: DivProps) {
  return <div data-slot="item-actions" className={cn('tw:flex tw:items-center tw:gap-2', className)} {...props} />;
}

export { Item, ItemMedia, ItemContent, ItemTitle, ItemDescription, ItemActions, ItemGroup };
