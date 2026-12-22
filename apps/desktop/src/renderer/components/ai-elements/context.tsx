// Vendored from AI Elements: github.com/vercel/ai-elements, packages/elements/src/context.tsx at commit
// ca8be600bfd01b3131f9bf6134b51602a71f4374. Apache-2.0 License, Copyright 2023 Vercel, Inc.
// Changed for frost (plan docs/plans/agent-ai-elements.md, Decisions 1 and 9; specs/design-tokens.spec.ts,
// TAILWIND_FENCE): every utility carries the `tw:` prefix and reads the Signal theme; `"use client"`, the context
// provider, Radix's HoverCard and its header, body and footer (the token and cost breakdown, `tokenlens`) are gone:
// frost's meter is one line of words (`contextMeter`), which the caller puts beside the ring and in its title;
// `Context` is a plain inline group, not a button; the ring's track is the border colour and its arc the caller's
// ink (no `opacity`), drawn from the top with the arc's own rotation (an SVG `transform` attribute, no `style`);
// the percent is the caller's text; no `style` prop.
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn';

/** The ring's box (its `viewBox` and the arc's rotation centre are written for it), and the size it is drawn at. */
const DRAWN = 14;
const SIZE = 20;
const STROKE = 2;
const RADIUS = (SIZE - STROKE) / 2;
const CENTER = SIZE / 2;

/** The share of the window used, 0 to 100 (`null`: no window, an empty ring). */
export const ContextIcon = ({ percent, className }: { readonly percent: number | null; readonly className?: string }) => {
  const circumference = 2 * Math.PI * RADIUS;
  const used = percent === null ? 0 : Math.min(100, Math.max(0, percent)) / 100;
  return (
    <svg data-slot="context-icon" className={cn('tw:shrink-0', className)} width={DRAWN} height={DRAWN} viewBox="0 0 20 20" aria-hidden="true">
      <circle className="tw:text-border" cx={CENTER} cy={CENTER} r={RADIUS} fill="none" stroke="currentColor" strokeWidth={STROKE} />
      <circle
        cx={CENTER}
        cy={CENTER}
        r={RADIUS}
        fill="none"
        stroke="currentColor"
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - used)}
        transform="rotate(-90 10 10)"
      />
    </svg>
  );
};

/** The ring and its short words, side by side. */
export const Context = ({ className, ...props }: Omit<ComponentProps<'div'>, 'style' | 'dangerouslySetInnerHTML'>) => (
  <div data-slot="context" className={cn('tw:inline-flex tw:min-w-0 tw:items-center tw:gap-1.5 tw:px-1 tw:text-xs tw:text-muted-foreground', className)} {...props} />
);
