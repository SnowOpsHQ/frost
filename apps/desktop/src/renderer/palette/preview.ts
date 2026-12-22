import { PALETTE_PREVIEW_MAX_CHARS, PALETTE_PREVIEW_MAX_LINES } from '@app/specs/command-palette.spec';
import type { PalettePreview } from './registry';

// What the command palette's preview pane shows (acceptance `command-palette.feature.md`). Pure.

/** The text a copy would write, cut to what the pane shows (`null`: nothing to copy). */
export function textPreview(value: string | null): PalettePreview | null {
  if (value === null || value === '') return null;
  // Bounded before it is split: a value may be up to `COPY_VALUE_MAX_CHARS` long.
  const start = value.slice(0, 2 * PALETTE_PREVIEW_MAX_CHARS).replaceAll('\r\n', '\n').trimEnd();
  const head = Array.from(start).slice(0, PALETTE_PREVIEW_MAX_CHARS).join('');
  const text = head.split('\n').slice(0, PALETTE_PREVIEW_MAX_LINES).join('\n');
  return text === start && value.length <= 2 * PALETTE_PREVIEW_MAX_CHARS ? { kind: 'text', text, cut: false } : { kind: 'text', text: `${text.trimEnd()}…`, cut: true };
}
