// Vendored from AI Elements: github.com/vercel/ai-elements, packages/elements/src/message.tsx at commit
// ca8be600bfd01b3131f9bf6134b51602a71f4374. Apache-2.0 License, Copyright 2023 Vercel, Inc.
// Changed for frost (plan docs/plans/agent-ai-elements.md, Decisions 1, 4 and 5; specs/design-tokens.spec.ts,
// TAILWIND_FENCE): every utility carries the `tw:` prefix and reads the Signal theme; `"use client"` and the AI SDK's
// `UIMessage` type are gone (`from` is `user` or `assistant`); the user's turn is the bubble (muted, at the end of the
// line, its last corner small), so there is no separate `bubble` file, and the side is a prop on `MessageContent`
// instead of the `group-[.is-user]` arbitrary variants; the content wraps instead of clipping; `MessageAction` is the
// vendored `Button` (ghost, `icon-sm`) named by its `label` (its `aria-label` and its `title`, in place of Radix's
// Tooltip); the branch selector, `MessageResponse` (Streamdown: frost draws a reply's Markdown with its own
// allowlist, `components/agent/markdown.tsx`) and the toolbar are gone; no `style` prop.
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';
import { Button, type ButtonProps } from '../ui/button';

type DivProps = Omit<ComponentProps<'div'>, 'style' | 'dangerouslySetInnerHTML'>;

export type MessageFrom = 'user' | 'assistant';

export type MessageProps = DivProps & { readonly from: MessageFrom };

/** One turn: the user's at the end of the line, the agent's across the column. */
export const Message = ({ className, from, ...props }: MessageProps) => (
  <div data-slot="message" data-from={from} className={cn('tw:flex tw:w-full tw:min-w-0 tw:flex-col tw:gap-1.5', from === 'user' ? 'tw:items-end' : 'tw:items-stretch', className)} {...props} />
);

export type MessageContentProps = DivProps & { readonly from: MessageFrom };

/** The turn's words: a bubble for the user's, the plain column for the agent's. */
export const MessageContent = ({ className, from, ...props }: MessageContentProps) => (
  <div
    data-slot="message-content"
    className={cn(
      'tw:flex tw:min-w-0 tw:max-w-full tw:flex-col tw:gap-2 tw:text-sm tw:text-foreground tw:wrap-anywhere',
      from === 'user' ? 'tw:max-w-5/6 tw:rounded-xl tw:rounded-br-sm tw:bg-muted tw:px-3 tw:py-2 tw:whitespace-pre-wrap' : null,
      className,
    )}
    {...props}
  />
);

/** The row of a turn's actions (Copy, Retry). */
export const MessageActions = ({ className, ...props }: DivProps) => <div data-slot="message-actions" className={cn('tw:-ml-1 tw:flex tw:items-center tw:gap-0.5', className)} {...props} />;

export type MessageActionProps = Omit<ButtonProps, 'aria-label' | 'title'> & {
  /** What the button does, said to assistive technology and shown on hover. */
  readonly label: string;
};

export const MessageAction = ({ label, variant = 'ghost', size = 'icon-sm', className, ...props }: MessageActionProps) => (
  <Button aria-label={label} title={label} variant={variant} size={size} className={cn('tw:text-faint', className)} {...props} />
);
