// Spec: specs/render-profile.spec.ts (RENDER_CONTROL_SIZE, RENDER_LABEL_MIN_ADDRESS_WIDTH_PX, RENDER_NOTES_MAX_HEIGHT),
// specs/tabs.spec.ts (ADDRESS_MIN_WIDTH_PX, TYPICAL_ORIGIN's 156px, CHROME_MIN_CONTENT_WIDTH_PX, CHROME_ROW_FIXED_PX)
// Acceptance: specs/render-profile.feature.md (The render control: the label drops in a narrow bar; The status bar's render
// chips; The notes row)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { SIGNAL_TOKENS } from '@app/specs/design-tokens.spec';
import { RENDER_CONTROL_SIZE, RENDER_LABEL_MIN_ADDRESS_WIDTH_PX, RENDER_NOTES_FOOT_STAYS_FROM, RENDER_NOTES_MAX_HEIGHT } from '@app/specs/render-profile.spec';
import { ADDRESS_AUDIT_FOLDED_PX, ADDRESS_MIN_WIDTH_PX, CHROME_MIN_CONTENT_WIDTH_PX, CHROME_ROW_FIXED_PX } from '@app/specs/tabs.spec';

const SOURCE = ['render-notes.css', 'styles.css'].map((name) => readFileSync(fileURLToPath(new URL(`../renderer/${name}`, import.meta.url)), 'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
/** The stylesheets, in load order, with every at-rule's own braces taken out, so the rules inside one read as top-level rules. */
const CSS = SOURCE.replace(/@(?:media|container)[^{]*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g, '$1');

/** The declarations of the rule whose selector list is exactly `selector`. */
function rule(selector: string): string {
  const found = [...CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((match) => match[1]!.trim() === selector);
  expect(found, selector).toBeDefined();
  return found![2]!;
}

const token = (name: string) => Number(Object.values(SIGNAL_TOKENS).flat().find((t) => t.name === name)?.light.replace('px', ''));

/** The width of text the input gets in an address bar `width` wide (the control folded or not). */
const inputRoom = (width: number, label: number) => width - (ADDRESS_MIN_WIDTH_PX - 156) - label;

test('render-control-sizes-are-the-stylesheets', () => {
  const size = RENDER_CONTROL_SIZE;
  expect(token('--h-chip')).toBe(size.height);
  expect(token('--icon-sm')).toBe(size.icon);
  expect(token('--space-1')).toBe(size.gap);
  expect(token('--space-2')).toBe(size.inline);
  const control = rule('.render-control');
  expect(control).toMatch(/height:\s*var\(--h-chip\);/);
  // Its inline room: its padding plus its 1px transparent border.
  expect(control).toMatch(/padding:\s*0 calc\(var\(--space-2\) - 1px\);/);
  expect(control).toMatch(/border:\s*1px solid transparent;/);
  expect(control).toMatch(/gap:\s*var\(--space-1\);/);
  expect(control).toMatch(/flex:\s*none;/);
  expect(rule('.render-control-icon')).toMatch(/width:\s*var\(--icon-sm\);/);
  expect(rule('.render-control-chevron')).toMatch(new RegExp(`width:\\s*${size.chevron}px;`));
  // Folded: its inline room, the icon, a gap and the chevron.
  expect(size.inline + size.icon + size.gap + size.chevron + size.inline).toBe(size.folded);
  // Its inset in the address bar: the bar's 1px border and --space-1 of start padding, the room its ring needs
  // inside the bar's clip (and the same as above and below it: (--h-field − --h-chip) / 2).
  expect(rule('.address')).toMatch(/padding:\s*0 var\(--space-1\);/);
  expect(1 + token('--space-1')).toBe(size.inset);
  expect((token('--h-field') - token('--h-chip')) / 2).toBe(size.inset);
  // The divider: a 1px --divider rule.
  const divider = rule('.render-control-divider');
  expect(divider).toMatch(/width:\s*1px;/);
  expect(divider).toMatch(/background:\s*var\(--divider\);/);
});

test('address-minimum-counts-the-control', () => {
  const { inset, folded } = RENDER_CONTROL_SIZE;
  const gap = token('--space-2');
  expect(rule('.address')).toMatch(/gap:\s*var\(--space-2\);/);
  // Start (border and padding), the folded control, the divider with a gap on either side, the badge and its
  // gap, the gap and the folded audit result, then the end padding and border: 139, beside TYPICAL_ORIGIN's
  // 156px of text.
  const fixed = inset + folded + gap + 1 + gap + token('--icon-sm') + gap + gap + ADDRESS_AUDIT_FOLDED_PX + inset;
  expect(fixed).toBe(139);
  expect(ADDRESS_MIN_WIDTH_PX).toBe(fixed + 156);
  // At the window's minimum the bar is 360px, under the label's threshold: the label drops and the input keeps 221.
  const atMinimum = CHROME_MIN_CONTENT_WIDTH_PX - CHROME_ROW_FIXED_PX;
  expect(atMinimum).toBeLessThan(RENDER_LABEL_MIN_ADDRESS_WIDTH_PX);
  expect(inputRoom(atMinimum, 0)).toBe(221);
  // Where the words show, the input keeps TYPICAL_ORIGIN's 156px beside the label (48px with its gap), "Not
  // secure" (68px) and the audit result's words ("Nothing to fix" is 64px over its fold).
  expect(inputRoom(RENDER_LABEL_MIN_ADDRESS_WIDTH_PX, 48 + 68 + 64)).toBeGreaterThanOrEqual(156);
});

test('label-drops-below-the-threshold', () => {
  // The address bar is the `address` inline-size container; the label is hidden below the threshold, and at the
  // same width "Not secure" and the audit result's words (chrome.css).
  expect(rule('.address')).toMatch(/container:\s*address \/ inline-size;/);
  const queries = [...SOURCE.matchAll(/@container\s+address\s*\(([^)]*)\)\s*\{([^{}]*\{[^{}]*\}[^{}]*)\}/g)];
  expect(queries).toHaveLength(1);
  // A container query measures the bar inside its border and padding (`inset` at either end), so the bar's own
  // threshold is written less those.
  const inner = RENDER_LABEL_MIN_ADDRESS_WIDTH_PX - 2 * RENDER_CONTROL_SIZE.inset;
  expect(inner).toBe(470);
  const chrome = readFileSync(fileURLToPath(new URL('../renderer/chrome.css', import.meta.url)), 'utf8');
  expect([...chrome.matchAll(/@container\s+address\s*\(([^)]*)\)/g)].map((query) => query[1])).toEqual([`width < ${inner}px`]);
  expect(queries[0]![1]!.replace(/\s+/g, ' ').trim()).toBe(`width < ${inner}px`);
  const inside = queries[0]![2]!;
  expect(inside).toMatch(/^\s*\.render-control-label\s*\{\s*display:\s*none;\s*\}\s*$/);
});

test('status-chips-shrink-and-never-widen-the-chrome', () => {
  // The chrome's one column is the window's width: no row's content widens it.
  expect(rule('.chrome')).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\);/);
  expect(rule('.status-bar')).toMatch(/min-width:\s*0;/);
  // The chips shrink; their text truncates; the icon, what is still to do and the pin never do, and a chip
  // never gets smaller than those.
  const chip = rule('.status-render-profile');
  expect(chip).toMatch(/flex:\s*0 1 auto;/);
  // Its least width is its content's, of which the text's column asks for 24px, not the whole line.
  expect(chip).toMatch(/min-width:\s*min-content;/);
  expect(chip).toMatch(/grid-template-columns:\s*auto minmax\(24px, auto\);/);
  expect(chip).toMatch(/overflow:\s*hidden;/);
  // A message beside it has only the room the chip leaves.
  expect(rule('.status-text:has(+ .status-render-profile)')).toMatch(/flex:\s*1 1 48px;/);
  // Only a chip that is a button (a notes toggle) has a hover: plain text does not look clickable.
  expect(SOURCE).toMatch(/\n:where\(button\)\.status-render-profile:hover:where\(/);
  expect(SOURCE).not.toMatch(/\n\.status-render-profile:hover/);
  const text = rule('.status-render-profile-text');
  expect(text).toMatch(/min-width:\s*0;/);
  expect(text).toMatch(/overflow:\s*hidden;/);
  expect(text).toMatch(/text-overflow:\s*ellipsis;/);
  for (const part of ['.status-render-profile-icon', '.status-render-profile-mark']) expect(rule(part), part).toMatch(/flex:\s*none;/);
});

test('notes-row-is-bounded-and-scrolls', () => {
  const notes = rule('.render-notes');
  expect(notes).toMatch(new RegExp(`max-height:\\s*min\\(${RENDER_NOTES_MAX_HEIGHT.percent}%, ${RENDER_NOTES_MAX_HEIGHT.px}px\\);`));
  expect(notes).toMatch(/flex:\s*none;/);
  expect(notes).toMatch(/contain:\s*inline-size;/);
  // It sets no display of its own, so its `hidden` attribute hides it.
  expect(notes).not.toMatch(/display:/);
  // The row is the one scroller; the foot, with Reload to apply and the close button, stays in view while the row
  // has the height for it, and scrolls with the notes in a shorter one.
  expect(notes).toMatch(/overflow:\s*hidden auto;/);
  expect(rule('.render-notes-foot')).toMatch(/position:\s*sticky;/);
  expect(rule('.render-notes-foot')).toMatch(new RegExp(`bottom:\\s*min\\(0px, \\(100% - ${RENDER_NOTES_FOOT_STAYS_FROM}px\\) \\* 100\\);`));
  expect(rule('.tool.render-notes-close')).toMatch(/width:\s*var\(--h-chip\);/);
  // While the custom field is open the header may wrap to more rows.
  const custom = rule(".page-header[data-mode='custom']");
  expect(custom).toMatch(/flex-wrap:\s*wrap;/);
  expect(custom).toMatch(/height:\s*auto;/);
});

// specs/render-profile.feature.md · custom-field-follows-the-page-header
test('custom-field-follows-the-page-header', () => {
  expect(rule('.page-header')).toMatch(/container-type:\s*inline-size;/);
  expect(rule(".page-header[data-mode='custom']")).toMatch(/container-name:\s*render-field;/);
  expect(SOURCE).toMatch(/@container render-field \(width < 540px\)\s*\{\s*\.render-custom\[data-kind='location'\]/);
});

test('no-fold-or-header-control-rules-remain', () => {
  for (const gone of ['render-control-chip', 'render-control-reload', 'render-control-tool', 'render-control-button', 'render-control-text', 'render-control-tag', 'render-notes-toggle', 'status-tab-overrides', 'status-render-profile-tag', 'data-folded', '.page-header > .render-control']) {
    expect(SOURCE.includes(gone), gone).toBe(false);
  }
});
