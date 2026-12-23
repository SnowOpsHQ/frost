import { PALETTE_PREVIEW_CUT_NOTE, PALETTE_PREVIEW_MAX_CHARS, PALETTE_PREVIEW_MAX_LINES, PALETTE_PREVIEW_PARTIAL_NOTE, PALETTE_PREVIEW_START_NOTE } from '@app/specs/command-palette.spec';
import type { PalettePreview } from './registry';

// What the command palette's preview pane shows (acceptance `command-palette.feature.md`). Pure.

/** The text a copy would write, cut to what the pane shows (`null`: nothing to copy); `partial`: the value itself is only part of its source. */
export function textPreview(value: string | null, partial = false): PalettePreview | null {
  if (value === null || value === '') return null;
  // Bounded before it is split: a value may be up to `COPY_VALUE_MAX_CHARS` long.
  const start = value.slice(0, 2 * PALETTE_PREVIEW_MAX_CHARS).replaceAll('\r\n', '\n').trimEnd();
  const head = Array.from(start).slice(0, PALETTE_PREVIEW_MAX_CHARS).join('');
  const text = head.split('\n').slice(0, PALETTE_PREVIEW_MAX_LINES).join('\n');
  const whole = text === start && value.length <= 2 * PALETTE_PREVIEW_MAX_CHARS;
  return { kind: 'text', text: whole ? text : `${text.trimEnd()}…`, cut: !whole, ...(partial ? { partial: true as const } : {}) };
}

/** What the pane says under the text: that it shows only the start, and whether the copy is short of the page too. */
export function previewNote({ cut, partial }: { readonly cut: boolean; readonly partial?: true }): string | null {
  if (partial) return cut ? `${PALETTE_PREVIEW_START_NOTE} ${PALETTE_PREVIEW_PARTIAL_NOTE}` : PALETTE_PREVIEW_PARTIAL_NOTE;
  return cut ? PALETTE_PREVIEW_CUT_NOTE : null;
}
