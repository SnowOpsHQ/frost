import type { PaletteShortcut } from './registry';

// The command palette's keyboard (acceptance `command-palette.feature.md`, Keyboard): what a key in
// the search box does to the list, and how a shortcut reads on this platform. Pure.

/** How far PageUp / PageDown move. */
export const PALETTE_PAGE_STEP = 8;

/** What a key does: move the active option, scroll its preview, run it, close the palette, nothing (consumed), or `null` (the search box's own key). */
export type PaletteKeyAction = { readonly type: 'move'; readonly index: number } | { readonly type: 'scroll'; readonly by: 1 | -1 } | { readonly type: 'run' } | { readonly type: 'close' } | { readonly type: 'none' };

export interface KeyPress {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
}

/**
 * `key` in the search box with option `active` of `count` active: ↑/↓ and Tab/Shift+Tab move
 * (wrapping), PageUp/PageDown jump `PALETTE_PAGE_STEP` (clamped), Alt+↑/↓ scroll the preview, Enter
 * runs, Esc closes. Tab never leaves the palette (it is consumed even with nothing listed). Any other
 * arrow or Enter with Ctrl, Alt or Meta, and every other key, are left to the search box.
 */
export function paletteKey(key: KeyPress, active: number, count: number): PaletteKeyAction | null {
  if (key.key === 'Escape') return { type: 'close' };
  const plain = !key.ctrlKey && !key.altKey && !key.metaKey;
  const wrap = (index: number) => ({ type: 'move', index: ((index % count) + count) % count }) as const;
  const clamp = (index: number) => ({ type: 'move', index: Math.max(0, Math.min(count - 1, index)) }) as const;
  switch (key.key) {
    case 'Tab':
      if (!plain) return null;
      return count === 0 ? { type: 'none' } : wrap(active + (key.shiftKey ? -1 : 1));
    case 'ArrowDown':
    case 'ArrowUp':
      if (key.altKey && !key.ctrlKey && !key.metaKey && !key.shiftKey) return { type: 'scroll', by: key.key === 'ArrowDown' ? 1 : -1 };
      if (!plain) return null;
      return count === 0 ? { type: 'none' } : wrap(active + (key.key === 'ArrowDown' ? 1 : -1));
    case 'PageDown':
    case 'PageUp':
      if (!plain) return null;
      return count === 0 ? { type: 'none' } : clamp(active + (key.key === 'PageDown' ? PALETTE_PAGE_STEP : -PALETTE_PAGE_STEP));
    case 'Enter':
      if (!plain) return null;
      return count === 0 || active < 0 ? { type: 'none' } : { type: 'run' };
    default:
      return null;
  }
}

/**
 * The active row in `ids` (the list as now shown): where the active action `activeId` is, else the
 * first row (no selection yet, or that action is gone), `-1` for an empty list. The selection is kept
 * as an action id, so a list that changes under it (a page's `pushState` adds "Go back") never makes
 * Enter run another action than the one shown selected.
 */
export function resolveActive(ids: readonly string[], activeId: string | null): number {
  if (ids.length === 0) return -1;
  const at = activeId === null ? -1 : ids.indexOf(activeId);
  return at >= 0 ? at : 0;
}

const MAC_MODIFIERS: Readonly<Record<string, string>> = { Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧' };
/** macOS lists modifiers in this order. */
const MAC_ORDER = ['Ctrl', 'Alt', 'Shift', 'Mod'];
// Phase 11 Task 11 (the keyboard shortcuts screen): the keypad keys in short words.
const KEY_NAMES: Readonly<Record<string, string>> = { Left: '←', Right: '→', Up: '↑', Down: '↓', NumpadAdd: 'Num +', NumpadSubtract: 'Num −', Numpad0: 'Num 0' };

/** `shortcut`'s keys as this platform names them, in its order: `⇧`, `⌘`, `R` on macOS, `Ctrl`, `Shift`, `R` elsewhere. */
export function shortcutParts(shortcut: PaletteShortcut, mac: boolean): string[] {
  const combo = typeof shortcut === 'string' ? shortcut : mac ? shortcut.mac : shortcut.other;
  const parts = combo.split('+');
  // `Mod++` would split into an empty key: the key is whatever follows the last modifier.
  const key = parts.pop() || '+';
  const name = KEY_NAMES[key] ?? key;
  if (mac) return [...MAC_ORDER.filter((m) => parts.includes(m)).map((m) => MAC_MODIFIERS[m]!), name];
  return [...parts.map((m) => (m === 'Mod' ? 'Ctrl' : m)), name];
}

/** The same as one label: `⇧⌘R` on macOS, `Ctrl+Shift+R` elsewhere. */
export function shortcutLabel(shortcut: PaletteShortcut, mac: boolean): string {
  return shortcutParts(shortcut, mac).join(mac ? '' : '+');
}
