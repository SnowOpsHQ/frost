// Vendored from AI Elements: github.com/vercel/ai-elements, packages/elements/src/suggestion.tsx at commit
// ca8be600bfd01b3131f9bf6134b51602a71f4374. Apache-2.0 License, Copyright 2023 Vercel, Inc.
// Changed for frost (plan docs/plans/agent-surfaces.md, Decisions 4 and 11; specs/design-tokens.spec.ts,
// TAILWIND_FENCE): every utility carries the `tw:` prefix; `Suggestions` is a wrapping row, not Radix's ScrollArea
// (which injects a `<style>` element the CSP refuses) in a single unwrapped line; a `Suggestion` draws its
// `suggestion` and nothing else (no `children`), so what is shown is what a press sends; the pill wraps its label
// (start-aligned, breaking a long word anywhere) and is never truncated; it builds on the vendored `Button`, at its
// extra-small size (plan docs/plans/agent-ai-elements.md, Decision 7: the panel's pills; the empty chat's starters
// are the same control).
import { useCallback, type ComponentProps } from 'react';
import { Button, type ButtonProps } from '../ui/button';
import { withOverrides } from '../../lib/cn';

export type SuggestionsProps = Omit<ComponentProps<'div'>, 'style' | 'dangerouslySetInnerHTML'>;

export const Suggestions = ({ className, ...props }: SuggestionsProps) => <div className={withOverrides('tw:flex tw:flex-wrap tw:items-start tw:gap-2', className)} {...props} />;

export type SuggestionProps = Omit<ButtonProps, 'onClick' | 'children'> & {
  suggestion: string;
  onClick?: (suggestion: string) => void;
};

export const Suggestion = ({ suggestion, onClick, className, variant = 'outline', size = 'suggestion', ...props }: SuggestionProps) => {
  const handleClick = useCallback(() => {
    onClick?.(suggestion);
  }, [onClick, suggestion]);

  return (
    <Button
      className={size === 'suggestion' ? className : withOverrides('tw:cursor-pointer tw:rounded-full tw:px-3 tw:text-start tw:wrap-anywhere', className)}
      onClick={handleClick}
      size={size}
      type="button"
      variant={variant}
      {...props}
    >
      {suggestion}
    </Button>
  );
};
