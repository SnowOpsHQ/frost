// Vendored from AI Elements: github.com/vercel/ai-elements, packages/elements/src/queue.tsx at commit
// ca8be600bfd01b3131f9bf6134b51602a71f4374. Apache-2.0 License, Copyright 2023 Vercel, Inc.
// Changed for frost (plan docs/plans/agent-surfaces.md, Decision 11; specs/design-tokens.spec.ts, TAILWIND_FENCE): every
// utility carries the `tw:` prefix and reads the Signal theme; only the parts a list of issues needs are kept
// (`Queue`, `QueueSectionLabel`, `QueueList`, `QueueItem`, `QueueItemContent`, `QueueItemDescription`): the todo
// and message types, the completed state, the indicator, actions, attachments, images and files are gone;
// `QueueList` is a plain list, not Radix's ScrollArea (which injects a `<style>` element the CSP refuses) with a
// fixed height; no Collapsible, so `QueueSectionLabel` is a static label (no chevron, count or icon, and no
// lucide-react); an item's text wraps (no `line-clamp-1`) and a non-interactive row has no hover tint; the
// container has no shadow; no `style` prop.
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

export type QueueProps = Omit<ComponentProps<'div'>, 'style' | 'dangerouslySetInnerHTML'>;

export const Queue = ({ className, ...props }: QueueProps) => <div className={cn('tw:flex tw:flex-col tw:gap-2 tw:rounded-lg tw:border tw:border-border tw:bg-background tw:p-3', className)} {...props} />;

export type QueueSectionLabelProps = Omit<ComponentProps<'p'>, 'style' | 'dangerouslySetInnerHTML'>;

export const QueueSectionLabel = ({ className, ...props }: QueueSectionLabelProps) => <p className={cn('tw:m-0 tw:text-sm tw:font-semibold tw:text-foreground', className)} {...props} />;

export type QueueListProps = Omit<ComponentProps<'ul'>, 'style' | 'dangerouslySetInnerHTML'>;

export const QueueList = ({ className, ...props }: QueueListProps) => <ul className={cn('tw:m-0 tw:flex tw:list-none tw:flex-col tw:gap-2 tw:p-0', className)} {...props} />;

export type QueueItemProps = Omit<ComponentProps<'li'>, 'style' | 'dangerouslySetInnerHTML'>;

export const QueueItem = ({ className, ...props }: QueueItemProps) => <li className={cn('tw:flex tw:items-start tw:gap-2 tw:text-sm', className)} {...props} />;

export type QueueItemContentProps = Omit<ComponentProps<'span'>, 'style' | 'dangerouslySetInnerHTML'>;

export const QueueItemContent = ({ className, ...props }: QueueItemContentProps) => <span className={cn('tw:min-w-0 tw:grow tw:wrap-break-word tw:text-foreground', className)} {...props} />;

export type QueueItemDescriptionProps = Omit<ComponentProps<'div'>, 'style' | 'dangerouslySetInnerHTML'>;

export const QueueItemDescription = ({ className, ...props }: QueueItemDescriptionProps) => <div className={cn('tw:wrap-break-word tw:text-xs tw:text-muted-foreground', className)} {...props} />;
