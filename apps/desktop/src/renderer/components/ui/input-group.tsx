// Vendored from shadcn/ui: github.com/shadcn-ui/ui, apps/v4/registry/new-york-v4/ui/input-group.tsx at commit
// c1ead5c92572ce6e95dc7bb3221feaf2b3aa59a7. MIT License, Copyright (c) 2023 shadcn.
// Changed for frost (plan docs/plans/agent-ai-elements.md, Decisions 1 and 9; specs/design-tokens.spec.ts,
// TAILWIND_FENCE and VENDORED_CONTROL_STATES): every utility carries the `tw:` prefix and reads the Signal theme;
// only the group, its addon (`block-start` and `block-end` rows, and inline ones) and the textarea are kept (the
// input, text and button variants are gone: a button in the group is the vendored `Button`); the group is one box
// at the panel's largest radius whose edge turns accent with a soft accent outline while its field has focus (an
// outline, not a ring: a box-shadow forced colours drop); the field keeps a transparent focus outline (forced
// colours draw it) and dims its text when disabled; the textarea is not resizable and grows with its text up to
// a bound (`field-sizing`); the addon's click focuses the field, as upstream; no arbitrary variants, no
// `aria-invalid` states, no `style` prop.
import type { ComponentProps, MouseEvent } from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { withOverrides } from '../../lib/cn';

type NoStyle<P> = Omit<P, 'style' | 'dangerouslySetInnerHTML'>;

function InputGroup({ className, ...props }: NoStyle<ComponentProps<'div'>>) {
  return (
    <div
      data-slot="input-group"
      role="group"
      className={withOverrides(
        'tw:relative tw:flex tw:w-full tw:min-w-0 tw:flex-col tw:rounded-xl tw:border tw:border-border tw:bg-background tw:has-focus-visible:border-primary tw:has-focus-visible:outline-3 tw:has-focus-visible:outline-primary-soft',
        className,
      )}
      {...props}
    />
  );
}

const inputGroupAddonVariants = cva('tw:flex tw:min-w-0 tw:items-center tw:gap-1', {
  variants: {
    align: {
      'inline-start': 'tw:order-first',
      'inline-end': 'tw:order-last',
      'block-start': 'tw:order-first tw:w-full tw:flex-wrap tw:justify-start tw:px-2 tw:pt-2',
      'block-end': 'tw:order-last tw:w-full tw:flex-nowrap tw:justify-between tw:p-1.5',
    },
  },
  defaultVariants: {
    align: 'inline-start',
  },
});

function InputGroupAddon({ className, align = 'inline-start', onClick, ...props }: NoStyle<ComponentProps<'div'>> & VariantProps<typeof inputGroupAddonVariants>) {
  return (
    <div
      role="group"
      data-slot="input-group-addon"
      data-align={align}
      className={withOverrides(inputGroupAddonVariants({ align }), className)}
      onClick={(event: MouseEvent<HTMLDivElement>) => {
        onClick?.(event);
        if ((event.target as HTMLElement).closest('button, input, [role="menu"], [role="dialog"]') !== null) return;
        event.currentTarget.parentElement?.querySelector('textarea')?.focus();
      }}
      {...props}
    />
  );
}

function InputGroupTextarea({ className, ...props }: NoStyle<ComponentProps<'textarea'>>) {
  return (
    <textarea
      data-slot="input-group-control"
      className={withOverrides(
        'tw:field-sizing-content tw:max-h-40 tw:min-h-14 tw:w-full tw:resize-none tw:border-0 tw:bg-transparent tw:px-3 tw:pt-2.5 tw:pb-1 tw:text-sm tw:text-foreground tw:placeholder:text-faint tw:focus-visible:outline-2 tw:focus-visible:outline-transparent tw:disabled:text-disabled tw:forced-colors:disabled:text-graytext',
        className,
      )}
      {...props}
    />
  );
}

export { InputGroup, InputGroupAddon, InputGroupTextarea };
