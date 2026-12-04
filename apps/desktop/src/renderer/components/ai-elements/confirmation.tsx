// Vendored from AI Elements: github.com/vercel/ai-elements, packages/elements/src/confirmation.tsx at commit
// ca8be600bfd01b3131f9bf6134b51602a71f4374. Apache-2.0 License, Copyright 2023 Vercel, Inc.
// Changed for frost (plan docs/plans/agent-ai-elements.md, Decisions 1 and 8; specs/design-tokens.spec.ts,
// TAILWIND_FENCE): every utility carries the `tw:` prefix and reads the Signal theme; `"use client"`, the AI SDK's
// approval and part states, the context and the Request / Accepted / Rejected switches are gone (main's broker
// owns the request, and the card shows only a waiting one: `components/agent/AgentApprovalCard.tsx`); the box is a
// `<section>` the caller labels and focuses (frost's approval card is a non-modal dialog), not shadcn's Alert, with
// a warning edge and no shadow; its head is an icon beside the title and the request's words; the facts are a
// `<dl>` of short rows (`ConfirmationFacts`, `ConfirmationFact`) whose values wrap anywhere; the actions sit at
// the end of the box and wrap on a narrow panel, and `ConfirmationAction` is the vendored `Button` at its small
// size; no `style` prop.
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { Button, type ButtonProps } from '../ui/button';

type NoStyle<P> = Omit<P, 'style' | 'dangerouslySetInnerHTML'>;

/** The request: a bordered box the caller labels (`aria-labelledby` its title) and may focus. */
export const Confirmation = ({ className, ...props }: NoStyle<ComponentProps<'section'>>) => (
  <section data-slot="confirmation" className={cn('tw:flex tw:min-w-0 tw:flex-col tw:gap-2.5 tw:rounded-lg tw:border tw:border-warn tw:bg-background tw:p-3 tw:text-sm tw:text-foreground', className)} {...props} />
);

export type ConfirmationHeaderProps = NoStyle<ComponentProps<'div'>> & {
  /** The mark beside the title (a code icon for JavaScript, a shield otherwise). */
  readonly icon: ReactNode;
};

/** The icon, then the title and its words. */
export const ConfirmationHeader = ({ className, icon, children, ...props }: ConfirmationHeaderProps) => (
  <div data-slot="confirmation-header" className={cn('tw:flex tw:items-start tw:gap-2.5', className)} {...props}>
    <span className="tw:flex tw:size-7 tw:shrink-0 tw:items-center tw:justify-center tw:rounded-md tw:bg-warn-soft tw:text-warn-ink" aria-hidden="true">
      {icon}
    </span>
    <div className="tw:flex tw:min-w-0 tw:flex-col tw:gap-0.5">{children}</div>
  </div>
);

export const ConfirmationTitle = ({ className, ...props }: NoStyle<ComponentProps<'h3'>>) => (
  <h3 data-slot="confirmation-title" className={cn('tw:m-0 tw:text-sm tw:font-semibold tw:text-foreground tw:wrap-anywhere', className)} {...props} />
);

export const ConfirmationDescription = ({ className, ...props }: NoStyle<ComponentProps<'p'>>) => (
  <p data-slot="confirmation-description" className={cn('tw:m-0 tw:text-xs tw:text-muted-foreground tw:wrap-anywhere', className)} {...props} />
);

/** The request's facts (Page, Opens, Asked by): short keys, values that wrap. */
export const ConfirmationFacts = ({ className, ...props }: NoStyle<ComponentProps<'dl'>>) => (
  <dl data-slot="confirmation-facts" className={cn('tw:m-0 tw:flex tw:flex-col tw:gap-1 tw:text-xs', className)} {...props} />
);

export type ConfirmationFactProps = NoStyle<ComponentProps<'div'>> & { readonly term: string };

export const ConfirmationFact = ({ className, term, children, ...props }: ConfirmationFactProps) => (
  <div data-slot="confirmation-fact" className={cn('tw:flex tw:min-w-0 tw:gap-2', className)} {...props}>
    <dt className="tw:w-16 tw:shrink-0 tw:text-faint">{term}</dt>
    <dd className="tw:m-0 tw:min-w-0 tw:text-foreground tw:wrap-anywhere">
      {children}
    </dd>
  </div>
);

/** The answers, at the end of the box; they wrap on a narrow panel. */
export const ConfirmationActions = ({ className, ...props }: NoStyle<ComponentProps<'div'>>) => (
  <div data-slot="confirmation-actions" className={cn('tw:flex tw:flex-wrap tw:items-center tw:justify-end tw:gap-2', className)} {...props} />
);

export const ConfirmationAction = ({ size = 'sm', ...props }: ButtonProps) => <Button size={size} {...props} />;
