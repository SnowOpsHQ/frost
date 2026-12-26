// Vendored from shadcn/ui: github.com/shadcn-ui/ui, apps/v4/registry/bases/base/ui/dropdown-menu.tsx at commit
// c1ead5c92572ce6e95dc7bb3221feaf2b3aa59a7. MIT License, Copyright (c) 2023 shadcn.
// Changed for frost (plan docs/plans/agent-ai-elements.md, Decisions 1, 2 and 9; specs/design-tokens.spec.ts,
// TAILWIND_FENCE and VENDORED_CONTROL_STATES): the Base UI variant (Base UI's Menu draws no `<style>` element and
// makes no Trusted Types policy; Task 0's probe ran it under the chrome's CSP: it opens, moves with the arrow keys
// and closes with Escape); `"use client"` and the icon placeholder are gone; the theme's `cn-*` classes are spelled
// out as `tw:` utilities on the Signal theme; only the parts the message box draws are kept (`DropdownMenu`, its
// trigger, content, group, label, radio group and radio item); the trigger is the vendored `Button`
// (`ghost`, `xs`); the content opens above its trigger by default, has a border and no shadow, and scrolls when
// tall (agent.css caps it to the available space); an item shows focus with the accent outline and its highlight with the
// hover fill, a disabled one dims its text, and its text wraps; a radio item marks the chosen one with a check;
// a plain item (a chat row's and the skill library's actions) takes a `destructive` ink; an icon trigger (`icon`)
// draws no chevron; submenus, checkbox items and shortcuts are gone; no `style` prop.
import type { ReactNode } from 'react';
import { Menu as MenuPrimitive } from '@base-ui/react/menu';
import { clsx } from 'clsx';
import { cn, withOverrides } from '../../lib/cn';
import { Button, type ButtonProps } from './button';

type NoStyle<P> = Omit<P, 'style' | 'className'> & { readonly className?: string };

function DropdownMenu(props: MenuPrimitive.Root.Props) {
  return <MenuPrimitive.Root data-slot="dropdown-menu" {...props} />;
}

/** The menu's button: the vendored `Button` (ghost, extra small), its label and a chevron; with `icon`, the icon alone. */
function DropdownMenuTrigger({ className, children, icon = false, variant = 'ghost', size = icon ? 'icon' : 'xs', ...props }: Omit<ButtonProps, 'children'> & { readonly children?: ReactNode; readonly icon?: boolean }) {
  // Both default sizes already own the menu spacing and wrapping.
  const classes = size === 'icon' || size === 'xs' ? className : cn('tw:gap-1 tw:wrap-anywhere', className);
  return (
    <MenuPrimitive.Trigger
      data-slot="dropdown-menu-trigger"
      render={<Button variant={variant} size={size} className={classes} />}
      {...props}
    >
      {children}
      {icon ? null : (
        <svg className="tw:shrink-0" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      )}
    </MenuPrimitive.Trigger>
  );
}

function DropdownMenuContent({
  className,
  compact = false,
  anchor,
  side = 'top',
  align = 'start',
  sideOffset = 6,
  ...props
}: NoStyle<MenuPrimitive.Popup.Props> & Pick<MenuPrimitive.Positioner.Props, 'anchor' | 'side' | 'align' | 'sideOffset'> & { readonly compact?: boolean }) {
  const classes = clsx('tw:flex tw:max-w-full tw:flex-col tw:gap-0.5 tw:overflow-y-auto tw:rounded-lg tw:border tw:border-border tw:bg-background tw:p-1.5 tw:text-sm tw:text-foreground', compact ? 'tw:w-44' : 'tw:w-64');
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner anchor={anchor} className="tw:z-50" side={side} align={align} sideOffset={sideOffset}>
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          className={withOverrides(classes, className)}
          {...props}
        />
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}

function DropdownMenuGroup(props: NoStyle<MenuPrimitive.Group.Props>) {
  return <MenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />;
}

function DropdownMenuLabel({ className, ...props }: NoStyle<MenuPrimitive.GroupLabel.Props>) {
  return <MenuPrimitive.GroupLabel data-slot="dropdown-menu-label" className={withOverrides('tw:px-2 tw:pt-1.5 tw:pb-0.5 tw:text-xs tw:font-semibold tw:text-faint', className)} {...props} />;
}

function DropdownMenuRadioGroup(props: NoStyle<MenuPrimitive.RadioGroup.Props>) {
  return <MenuPrimitive.RadioGroup data-slot="dropdown-menu-radio-group" {...props} />;
}

const ITEM =
  'tw:flex tw:w-full tw:cursor-default tw:items-start tw:gap-2 tw:rounded-md tw:border tw:border-transparent tw:px-2 tw:py-1.5 tw:text-start tw:wrap-anywhere tw:select-none tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-primary tw:data-highlighted:bg-accent tw:data-disabled:text-disabled tw:disabled:text-disabled tw:forced-colors:disabled:text-graytext tw:forced-colors:disabled:border-graytext';

/** An action: the menu closes and focus returns to its button, unless the press moves it. */
function DropdownMenuItem({ className, destructive = false, ...props }: NoStyle<MenuPrimitive.Item.Props> & { readonly destructive?: boolean }) {
  return <MenuPrimitive.Item data-slot="dropdown-menu-item" className={withOverrides(clsx(ITEM, destructive && 'tw:text-danger-ink'), className)} {...props} />;
}

/** A choice: the check marks the chosen one; the item closes the menu when chosen. */
function DropdownMenuRadioItem({ className, children, closeOnClick = true, ...props }: NoStyle<MenuPrimitive.RadioItem.Props>) {
  return (
    <MenuPrimitive.RadioItem data-slot="dropdown-menu-radio-item" closeOnClick={closeOnClick} className={withOverrides(ITEM, className)} {...props}>
      <span className="tw:mt-0.5 tw:flex tw:size-3.5 tw:shrink-0 tw:items-center tw:justify-center tw:text-primary">
        <MenuPrimitive.RadioItemIndicator>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12l5 5L20 7" />
          </svg>
        </MenuPrimitive.RadioItemIndicator>
      </span>
      <span className="tw:flex tw:min-w-0 tw:grow tw:flex-col">{children}</span>
    </MenuPrimitive.RadioItem>
  );
}

export { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem };
