// Vendored from AI Elements: github.com/vercel/ai-elements, packages/elements/src/attachments.tsx at commit
// ca8be600bfd01b3131f9bf6134b51602a71f4374. Apache-2.0 License, Copyright 2023 Vercel, Inc.
// Changed for frost (plan docs/plans/agent-ai-elements.md, Decisions 1 and 9; specs/design-tokens.spec.ts,
// TAILWIND_FENCE): every utility carries the `tw:` prefix and reads the Signal theme; `"use client"`, the AI SDK's
// file parts, the context, media previews (images and video are never loaded here), the grid and list variants
// and the HoverCard are gone: an attachment is an attached tab, drawn as an inline chip (a globe, its title, its
// origin, its state) with a Remove button (the vendored `Button`, named by its label); `Attachments` is a list of
// chips that wraps; the title wraps anywhere instead of truncating; no `style` prop.
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Button, type ButtonProps } from '../ui/button';

type NoStyle<P> = Omit<P, 'style' | 'dangerouslySetInnerHTML'>;

/** The chips, in a row that wraps. */
export const Attachments = ({ className, ...props }: NoStyle<ComponentProps<'ul'>>) => (
  <ul data-slot="attachments" className={cn('tw:m-0 tw:flex tw:min-w-0 tw:list-none tw:flex-wrap tw:gap-1 tw:p-0', className)} {...props} />
);

/** One chip: a globe, then the caller's words, then its Remove. */
export const Attachment = ({ className, children, ...props }: NoStyle<ComponentProps<'li'>>) => (
  <li data-slot="attachment" className={cn('tw:flex tw:min-w-0 tw:max-w-full tw:items-center tw:gap-1.5 tw:rounded-md tw:border tw:border-border tw:bg-muted tw:py-0.5 tw:pr-0.5 tw:pl-2 tw:text-xs', className)} {...props}>
    <svg className="tw:shrink-0 tw:text-faint" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
    </svg>
    {children}
  </li>
);

/** The chip's words: what the caller puts in (a title, an origin, a state), wrapping. */
export const AttachmentInfo = ({ className, ...props }: NoStyle<ComponentProps<'span'>>) => (
  <span data-slot="attachment-info" className={cn('tw:flex tw:min-w-0 tw:flex-wrap tw:items-baseline tw:gap-x-1.5 tw:wrap-anywhere', className)} {...props} />
);

export type AttachmentRemoveProps = Omit<ButtonProps, 'aria-label' | 'title' | 'children'> & {
  /** What the button says to assistive technology (the chip's name in it). */
  readonly label: string;
  /** Shown on hover. */
  readonly hint: string;
  readonly icon?: ReactNode;
};

export const AttachmentRemove = ({ label, hint, icon, variant = 'ghost', size = 'icon-sm', ...props }: AttachmentRemoveProps) => (
  <Button aria-label={label} title={hint} variant={variant} size={size} {...props}>
    {icon ?? (
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    )}
  </Button>
);
