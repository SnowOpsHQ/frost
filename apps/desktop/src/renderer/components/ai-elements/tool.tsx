// Vendored from AI Elements: github.com/vercel/ai-elements, packages/elements/src/tool.tsx at commit
// ca8be600bfd01b3131f9bf6134b51602a71f4374. Apache-2.0 License, Copyright 2023 Vercel, Inc.
// Changed for frost (plan docs/plans/agent-ai-elements.md, Decisions 1, 2 and 6; specs/design-tokens.spec.ts,
// TAILWIND_FENCE and VENDORED_CONTROL_STATES): every utility carries the `tw:` prefix and reads the Signal theme;
// `"use client"`, the AI SDK's part types, lucide's icons and the status badge are gone; a call is one row of a
// trace (`Trace`, a list joined by a 1px line down its left edge) instead of a bordered card: the row's button
// is its status icon (drawn on the line), its title (the caller's words; it wraps, never truncated) and a
// chevron, and it folds open (Base UI's Collapsible, `components/ui/collapsible`, kept mounted while folded) to
// what the caller puts inside (`components/agent/AgentToolCard.tsx` draws the Input and Output `CodeBlock`s,
// so `ToolInput` and `ToolOutput` are gone); the icon is a spinner while the call runs, a check when done, a
// cross when it failed, a slash when it was denied or expired and a clock while it waits for the user; the
// spinner's turn and the chevron's quarter turn when open are `agent.css`'s (by `data-slot`, `data-icon` and Base
// UI's `data-panel-open`: the fence's utilities make no keyframes and no group selectors); the open/close
// animation and `uppercase` captions are gone; focus shows as the accent outline; no `style` prop.
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible';

type NoStyle<P> = Omit<P, 'style' | 'className' | 'dangerouslySetInnerHTML'> & { readonly className?: string };

/** A reply's calls, in order, joined by a line. */
export const Trace = ({ className, ...props }: NoStyle<ComponentProps<'ol'>>) => (
  <ol data-slot="trace" className={cn('tw:m-0 tw:ml-2 tw:flex tw:list-none tw:flex-col tw:border-l tw:border-border tw:p-0', className)} {...props} />
);

export type ToolProps = NoStyle<ComponentProps<typeof Collapsible>>;

/** One call: a row of the trace that folds open. */
export const Tool = ({ className, ...props }: ToolProps) => <Collapsible data-slot="tool" render={<li />} className={cn('tw:min-w-0', className)} {...props} />;

/** What the row's icon says: the call is running, done, failed, was not run, or waits for the user. */
export type ToolIcon = 'running' | 'done' | 'failed' | 'stopped' | 'waiting';

const ICON_INK: Readonly<Record<ToolIcon, string>> = {
  running: 'tw:text-primary',
  done: 'tw:text-ok-ink',
  failed: 'tw:text-danger-ink',
  stopped: 'tw:text-faint',
  waiting: 'tw:text-warn-ink',
};

function ToolIconGlyph({ icon }: { readonly icon: ToolIcon }) {
  const common = { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;
  switch (icon) {
    case 'running':
      return (
        <svg {...common}>
          <path d="M21 12a9 9 0 1 1-6.2-8.6" />
        </svg>
      );
    case 'done':
      return (
        <svg {...common}>
          <path d="M5 12l5 5L20 7" />
        </svg>
      );
    case 'failed':
      return (
        <svg {...common}>
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      );
    case 'stopped':
      return (
        <svg {...common} strokeWidth={2}>
          <circle cx="12" cy="12" r="9" />
          <path d="M5.6 18.4L18.4 5.6" />
        </svg>
      );
    case 'waiting':
      return (
        <svg {...common} strokeWidth={2}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
  }
}

export type ToolHeaderProps = Omit<NoStyle<ComponentProps<typeof CollapsibleTrigger>>, 'title' | 'children'> & {
  readonly icon: ToolIcon;
  /** The row's words (`AGENT_TRACE_TITLES`). */
  readonly title: ReactNode;
  /** After the title: a chip, the status in words. */
  readonly children?: ReactNode;
};

/** The row's button: its icon on the line, its title, then a chevron that turns when open. */
export const ToolHeader = ({ className, icon, title, children, ...props }: ToolHeaderProps) => (
  <CollapsibleTrigger
    data-slot="tool-header"
    className={cn(
      'tw:-ml-2 tw:flex tw:w-full tw:items-start tw:gap-2 tw:rounded-md tw:border tw:border-transparent tw:bg-transparent tw:py-1 tw:pr-1.5 tw:pl-0 tw:text-start tw:text-xs tw:text-muted-foreground tw:hover:text-foreground tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-primary tw:disabled:text-disabled tw:forced-colors:disabled:text-graytext tw:forced-colors:disabled:border-graytext',
      className,
    )}
    {...props}
  >
    <span data-slot="tool-icon" data-icon={icon} className={cn('tw:flex tw:size-4 tw:shrink-0 tw:items-center tw:justify-center tw:bg-sheet', ICON_INK[icon])}>
      <ToolIconGlyph icon={icon} />
    </span>
    <span className="tw:min-w-0 tw:grow tw:wrap-anywhere">{title}</span>
    {children}
    <svg data-slot="tool-chevron" className="tw:mt-0.5 tw:shrink-0 tw:text-faint" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  </CollapsibleTrigger>
);

/** What the row folds open to (kept in the document, hidden, while folded). */
export const ToolContent = ({ className, ...props }: NoStyle<ComponentProps<typeof CollapsibleContent>>) => (
  <CollapsibleContent data-slot="tool-content" className={cn('tw:flex tw:min-w-0 tw:flex-col tw:gap-2 tw:pt-1 tw:pr-0 tw:pb-2 tw:pl-3', className)} {...props} />
);
