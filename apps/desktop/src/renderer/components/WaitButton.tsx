import type { ComponentProps } from 'react';

/**
 * A button that can't be pressed while `waiting` (its call runs, or there is nothing to do) but stays
 * focusable (`aria-disabled`): a focused button that becomes `disabled` drops focus to the body, where Esc
 * no longer closes the sheet. A submit button submits nothing meanwhile, Enter in its form included.
 */
export function WaitButton({ waiting, onClick, ...button }: ComponentProps<'button'> & { readonly waiting: boolean }) {
  return (
    <button
      {...button}
      aria-disabled={waiting || undefined}
      onClick={(event) => {
        if (waiting) event.preventDefault();
        else onClick?.(event);
      }}
    />
  );
}
