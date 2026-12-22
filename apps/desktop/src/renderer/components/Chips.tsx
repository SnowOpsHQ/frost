import type { ComponentProps, ReactNode } from 'react';

// Filter chips with counts (specs/surface-parts.feature.md): a named group of toggle buttons. The count
// is inside its button, so it is part of the chip's accessible name.

export function ChipGroup({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="seo-chips" role="group" aria-label={label}>
      {children}
    </div>
  );
}

interface ChipProps extends Omit<ComponentProps<'button'>, 'type' | 'className' | 'aria-pressed'> {
  readonly pressed: boolean;
  /** Already formatted (`formatCount`). */
  readonly count?: string;
  readonly countTestId?: string;
}

/** One filter. Other button attributes (`data-*`, `disabled`, `onClick`) pass through. */
export function Chip({ pressed, count, countTestId, children, ...button }: ChipProps) {
  return (
    <button {...button} type="button" className="seo-chip-button" aria-pressed={pressed}>
      {children}
      {count === undefined ? null : (
        <span className="seo-segment-count" data-testid={countTestId}>
          {count}
        </span>
      )}
    </button>
  );
}
