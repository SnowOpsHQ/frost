// Spec: specs/render-profile.spec.ts (RENDER_CONTROL_SIZE, RENDER_RESET_WHEN_FOLDED, RENDER_NOTES_MAX_HEIGHT),
// specs/tabs.spec.ts (ACTIVE_TAB_MIN_WIDTH_PX), specs/seo-sidebar.spec.ts (PAGE_MIN_WIDTH)
// Acceptance: specs/render-profile.feature.md (The render control: the folded worst case; The notes row)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { SIGNAL_TOKENS } from '@app/specs/design-tokens.spec';
import { RENDER_CONTROL_SIZE, RENDER_NOTES_MAX_HEIGHT, RENDER_RESET_WHEN_FOLDED } from '@app/specs/render-profile.spec';
import { PAGE_MIN_WIDTH } from '@app/specs/seo-sidebar.spec';
import { ACTIVE_TAB_MIN_WIDTH_PX } from '@app/specs/tabs.spec';

const CSS = readFileSync(fileURLToPath(new URL('../renderer/styles.css', import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The declarations of the rule whose selector list is exactly `selector`. */
function rule(selector: string): string {
  const found = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((match) => match[1]!.trim() === selector);
  expect(found, selector).toBeDefined();
  return found![2]!;
}

const token = (name: string) => Number(Object.values(SIGNAL_TOKENS).flat().find((t) => t.name === name)?.light.replace('px', ''));

test('render-control-sizes-are-the-stylesheets', () => {
  const size = RENDER_CONTROL_SIZE;
  expect(token('--h-chip')).toBe(size.button);
  expect(token('--icon-sm')).toBe(size.icon);
  expect(token('--space-1')).toBe(size.gap);
  // A focused button's ring reaches 4px out: the gap before it (or the header's padding after the last).
  expect(size.ringRoom).toBe(token('--space-1'));
  // The chip's inline room: its padding plus its 1px border.
  expect(rule('.render-control-chip')).toMatch(/padding:\s*0 calc\(var\(--space-2\) - 1px\);/);
  expect(rule('.render-control-chip')).toMatch(/border:\s*1px solid transparent;/);
  expect(token('--space-2')).toBe(size.chipInline);
  expect(rule('.render-control-chip')).toMatch(/height:\s*var\(--h-chip\);/);
  expect(rule('.render-control-icon')).toMatch(/width:\s*var\(--icon-sm\);/);
  expect(rule('.render-control-mark')).toMatch(new RegExp(`width:\\s*${size.mark}px;`));
  expect(rule('.render-control')).toMatch(/gap:\s*var\(--space-1\);/);
  // Folded, the chip's icon and marks sit with no gap.
  expect(rule(".render-control[data-folded='true'] .render-control-chip")).toMatch(/gap:\s*0;/);
  expect(rule('.render-control-button,\n.render-control-tool')).toMatch(/width:\s*var\(--h-chip\);/);
  // The summary's least width leaves its text out (the fold is what gives way, not the buttons).
  expect(rule('.render-control-text')).toMatch(/grid-template-columns:\s*minmax\(0, max-content\);/);
  // It takes the header's shrinking before the tablist does.
  expect(rule('.render-control')).toMatch(/flex:\s*0 1000000 auto;/);
});

test('folded-header-fits-the-page-minimum', () => {
  const { button, icon, chipInline, mark, gap, ringRoom } = RENDER_CONTROL_SIZE;
  const padding = token('--space-1');
  // The header's padding at either end; the last button's ring room is the end padding.
  const ends = 2 * padding;
  expect(ringRoom).toBeLessThanOrEqual(padding);
  // The active tab at its readable minimum with its ring room on both sides (the tablist's --one-tab).
  const tabs = ACTIVE_TAB_MIN_WIDTH_PX + 2 * ringRoom;
  // New tab: the header's gap after the tablist, given back by its own start margin (its ring lies in the
  // tablist's ring room).
  const newTab = gap + button - padding;
  // The folded chip: its inline room, the icon, the warning mark and the pin mark (no gap between them).
  const chip = chipInline + icon + mark + mark + chipInline;
  // Then, each after a gap that is its ring room: the chip, Reload to apply as an icon, Reset, the notes toggle.
  const control = gap + chip + (gap + button) + (RENDER_RESET_WHEN_FOLDED ? gap + button : 0) + (gap + button);
  const worst = ends + tabs + newTab + control;
  expect(chip).toBe(52);
  expect(worst).toBe(318);
  expect(worst).toBeLessThanOrEqual(PAGE_MIN_WIDTH);
  // Reset stays when folded because it fits; without it the sum would be 286, and nothing else gives way.
  expect(RENDER_RESET_WHEN_FOLDED).toBe(worst <= PAGE_MIN_WIDTH);
  // The header's own ends and gap, which the sum counts on.
  expect(rule('.page-header')).toMatch(/padding:\s*0 var\(--space-1\);/);
  expect(rule('.page-header')).toMatch(/gap:\s*var\(--space-1\);/);
  expect(token('--space-1')).toBe(gap);
  expect(rule('.tabs')).toMatch(/min-width:\s*var\(--one-tab\);/);
  expect(rule('.new-tab')).toMatch(/margin-inline:\s*calc\(-1 \* var\(--space-1\)\) 0;/);
});

test('notes-row-is-bounded-and-scrolls', () => {
  const notes = rule('.render-notes');
  expect(notes).toMatch(new RegExp(`max-height:\\s*min\\(${RENDER_NOTES_MAX_HEIGHT.percent}%, ${RENDER_NOTES_MAX_HEIGHT.px}px\\);`));
  expect(notes).toMatch(/overflow-y:\s*auto;/);
  expect(notes).toMatch(/flex:\s*none;/);
  // It does not set a display, so its `hidden` attribute hides it.
  expect(notes).not.toMatch(/display:/);
  // While the custom field is open the header may wrap to more rows.
  const custom = rule(".page-header[data-mode='custom']");
  expect(custom).toMatch(/flex-wrap:\s*wrap;/);
  expect(custom).toMatch(/height:\s*auto;/);
});
