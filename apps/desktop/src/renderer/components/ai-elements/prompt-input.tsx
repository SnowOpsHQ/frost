// Vendored from AI Elements: github.com/vercel/ai-elements, packages/elements/src/prompt-input.tsx at commit
// ca8be600bfd01b3131f9bf6134b51602a71f4374. Apache-2.0 License, Copyright 2023 Vercel, Inc.
// Changed for frost (plan docs/plans/agent-ai-elements.md, Decisions 1 and 9; specs/design-tokens.spec.ts,
// TAILWIND_FENCE and VENDORED_CONTROL_STATES): every utility carries the `tw:` prefix and reads the Signal theme;
// `"use client"`, the provider and controller, file and screenshot attachments, drag and drop, the referenced
// sources, the action menu, Select, HoverCard, Tabs and Command (Radix and cmdk) are gone: frost's message box keeps
// its own state (`components/agent/AgentComposer.tsx`), attaches tabs through main, and draws its menus with the
// vendored Base UI `dropdown-menu` and `popover`; `PromptInput` is a `<form>` around the vendored `InputGroup` and
// calls `onSubmit` with no message object; `PromptInputTextarea` leaves Enter to its caller (the composer's
// `composerKey`); `PromptInputSubmit` is the vendored `Button`, round, named by its `label`, and draws the
// caller's icon (no status switch: Stop is a separate button the caller draws while a turn runs); the
// toolbar's tools wrap on a narrow panel instead of clipping; no `style` prop.
import type { ComponentProps, FormEvent, ReactNode } from 'react';
import { withOverrides } from '../../lib/cn';
import { Button, type ButtonProps } from '../ui/button';
import { InputGroup, InputGroupAddon, InputGroupTextarea } from '../ui/input-group';

type NoStyle<P> = Omit<P, 'style' | 'dangerouslySetInnerHTML'>;

export type PromptInputProps = Omit<NoStyle<ComponentProps<'form'>>, 'onSubmit'> & {
  /** Enter in the field or the submit button: the form's own submit, already prevented. */
  readonly onSubmit: () => void;
  /** The box takes the muted fill while it cannot be used (a turn runs), not merely because Send is disabled. */
  readonly busy?: boolean;
};

/** The message box: one bordered box (the chips, the field, the toolbar) in a form. */
export const PromptInput = ({ className, onSubmit, busy = false, children, ...props }: PromptInputProps) => (
  <form
    data-slot="prompt-input"
    className={withOverrides('tw:w-full tw:min-w-0', className)}
    onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      onSubmit();
    }}
    {...props}
  >
    <InputGroup className={busy ? 'tw:bg-muted' : undefined}>{children}</InputGroup>
  </form>
);

/** Above the field: the attachment chips. */
export const PromptInputHeader = (props: NoStyle<ComponentProps<typeof InputGroupAddon>>) => (
  <InputGroupAddon align="block-start" {...props} />
);

export const PromptInputTextarea = (props: NoStyle<ComponentProps<typeof InputGroupTextarea>>) => <InputGroupTextarea {...props} />;

/** Under the field: the tools at the start, the submit at the end. */
export const PromptInputFooter = (props: NoStyle<ComponentProps<typeof InputGroupAddon>>) => (
  <InputGroupAddon align="block-end" {...props} />
);

export const PromptInputTools = ({ end, className, ...props }: NoStyle<ComponentProps<'div'>> & { end?: boolean }) => (
  <div
    data-slot="prompt-input-tools"
    className={withOverrides(
      end ? 'tw:flex tw:min-w-0 tw:items-center tw:gap-1 tw:shrink-0 tw:flex-nowrap' : 'tw:flex tw:min-w-0 tw:items-center tw:gap-1 tw:flex-1 tw:flex-wrap',
      className,
    )}
    {...props}
  />
);

export type PromptInputButtonProps = Omit<ButtonProps, 'aria-label' | 'title'> & { readonly label: string };

/** A tool of the toolbar: a ghost round button named by its label. */
export const PromptInputButton = ({ label, variant = 'ghost', size = 'round', ...props }: PromptInputButtonProps) => <Button aria-label={label} title={label} variant={variant} size={size} {...props} />;

export type PromptInputSubmitProps = Omit<ButtonProps, 'aria-label' | 'title' | 'type' | 'children'> & {
  readonly label: string;
  readonly icon: ReactNode;
};

/** Send (or Run): the box's submit, round and filled. */
export const PromptInputSubmit = ({ label, icon, variant = 'primary', size = 'round', ...props }: PromptInputSubmitProps) => (
  <Button type="submit" aria-label={label} title={label} variant={variant} size={size} {...props}>
    {icon}
  </Button>
);
