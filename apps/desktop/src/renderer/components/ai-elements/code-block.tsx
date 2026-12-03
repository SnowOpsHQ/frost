// Vendored from AI Elements: github.com/vercel/ai-elements, packages/elements/src/code-block.tsx at commit
// ca8be600bfd01b3131f9bf6134b51602a71f4374. Apache-2.0 License, Copyright 2023 Vercel, Inc.
// Changed for frost (plan docs/plans/agent-ai-elements.md, Decisions 1, 4, 6 and 8; specs/design-tokens.spec.ts,
// TAILWIND_FENCE): every utility carries the `tw:` prefix and reads the Signal theme; plain text only: no Shiki,
// no syntax colouring, no line numbers, no theme switch and no HTML string (the code is a React text child of a
// `<pre>`, so markup in it stays text); no copy button (the chrome has no clipboard: main writes it, and a code
// block has no main-side source to copy from); the header is a caption (its words are the caller's: "Input",
// the untrusted output's label, the language); the block wraps (`pre-wrap`, breaking anywhere: nothing hides past
// its right edge) and scrolls when taller than its bound, and may be focused to scroll from the keyboard; the
// monospace face is the panel's (`agent.css` sets `--text-mono` on code); no `style` prop.
import type { ComponentProps, ReactNode, Ref } from 'react';
import { cn } from '../../lib/cn';

type NoStyle<P> = Omit<P, 'style' | 'dangerouslySetInnerHTML'>;

export type CodeBlockProps = NoStyle<ComponentProps<'div'>> & {
  /** The code, drawn as text. */
  readonly code: string;
  /** The caption above it (none: no header). */
  readonly caption?: ReactNode;
  /** Props for the `<pre>` (its test id, its label, a ref to measure it, its scroll handler). */
  readonly preProps?: NoStyle<ComponentProps<'pre'>> & { readonly ref?: Ref<HTMLPreElement> } & { readonly [data: `data-${string}`]: string | undefined };
};

export const CodeBlock = ({ code, caption, preProps, className, ...props }: CodeBlockProps) => {
  const { className: preClass, ...pre } = preProps ?? {};
  return (
    <div data-slot="code-block" className={cn('tw:flex tw:min-w-0 tw:flex-col tw:rounded-md tw:border tw:border-border tw:bg-background', className)} {...props}>
      {caption !== undefined ? <div className="tw:border-b tw:border-border tw:px-2.5 tw:py-1 tw:text-xs tw:font-medium tw:text-faint">{caption}</div> : null}
      <pre
        className={cn(
          'tw:m-0 tw:max-h-60 tw:overflow-y-auto tw:px-2.5 tw:py-2 tw:text-foreground tw:wrap-anywhere tw:whitespace-pre-wrap tw:focus-visible:outline-2 tw:focus-visible:outline-offset-2 tw:focus-visible:outline-primary',
          preClass,
        )}
        {...pre}
      >
        {code}
      </pre>
    </div>
  );
};
