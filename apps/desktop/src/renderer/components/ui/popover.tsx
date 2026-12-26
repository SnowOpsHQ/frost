// Vendored from shadcn/ui: github.com/shadcn-ui/ui, apps/v4/registry/bases/base/ui/popover.tsx at commit
// c1ead5c92572ce6e95dc7bb3221feaf2b3aa59a7. MIT License, Copyright (c) 2023 shadcn.
// Changed for frost (plan docs/plans/agent-ai-elements.md, Decisions 1, 2 and 9; specs/design-tokens.spec.ts,
// TAILWIND_FENCE): the Base UI variant (Base UI's Popover draws no `<style>` element and makes no Trusted Types
// policy); `"use client"` is gone; the theme's `cn-*` classes are spelled out as `tw:` utilities on the Signal
// theme; only `Popover`, its trigger and its content are kept (the header, title and description are gone); the
// trigger is the vendored `Button` (`ghost`, `xs`); the content opens above its trigger by default, has a border
// and no shadow, and scrolls within the space capped by agent.css; no `style` prop. The Skill menu has a search field, which
// a menu's type-ahead would take over.
import type { ReactNode } from 'react';
import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import { cn, withOverrides } from '../../lib/cn';
import { Button, type ButtonProps } from './button';

type NoStyle<P> = Omit<P, 'style' | 'className'> & { readonly className?: string };

function Popover(props: PopoverPrimitive.Root.Props) {
  return <PopoverPrimitive.Root data-slot="popover" {...props} />;
}

/** The popover's button: the vendored `Button` (ghost, extra small), its label and a chevron. */
function PopoverTrigger({ className, children, variant = 'ghost', size = 'xs', ...props }: Omit<ButtonProps, 'children'> & { readonly children?: ReactNode }) {
  return (
    <PopoverPrimitive.Trigger
      data-slot="popover-trigger"
      render={<Button variant={variant} size={size} className={cn('tw:max-w-full tw:gap-1 tw:wrap-anywhere', className)} />}
      {...props}
    >
      {children}
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
        <path d="M6 9l6 6 6-6" />
      </svg>
    </PopoverPrimitive.Trigger>
  );
}

function PopoverContent({
  className,
  anchor,
  side = 'top',
  align = 'start',
  sideOffset = 6,
  ...props
}: NoStyle<PopoverPrimitive.Popup.Props> & Pick<PopoverPrimitive.Positioner.Props, 'anchor' | 'side' | 'align' | 'sideOffset'>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner anchor={anchor} className="tw:z-50" side={side} align={align} sideOffset={sideOffset}>
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          className={withOverrides('tw:flex tw:w-72 tw:max-w-full tw:flex-col tw:gap-0.5 tw:overflow-y-auto tw:rounded-lg tw:border tw:border-border tw:bg-background tw:p-1.5 tw:text-sm tw:text-foreground', className)}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  );
}

export { Popover, PopoverTrigger, PopoverContent };
