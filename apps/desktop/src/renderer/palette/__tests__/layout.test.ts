// Spec: specs/command-palette.spec.ts (PALETTE_SHEET_MIN_HEIGHT, fullscreen)
// Acceptance: specs/command-palette.feature.md (palette-fits-and-closes-for-fullscreen; the CSS sizes:
// src/__tests__/palette-styles.test.ts, sheet-sizes-match-styles)
import { describe, expect, test } from 'vitest';
import { PALETTE_SHEET_MIN_HEIGHT } from '@app/specs/command-palette.spec';
import { closesForFullscreen, columnContentHeight, paletteFits } from '../layout';

describe('palette layout', () => {
  test('palette-fits-and-closes-for-fullscreen', () => {
    // Never open invisible: a column shorter than the minimum sheet does not open it.
    expect(paletteFits(PALETTE_SHEET_MIN_HEIGHT)).toBe(true);
    expect(paletteFits(PALETTE_SHEET_MIN_HEIGHT - 1)).toBe(false);
    expect(paletteFits(0)).toBe(false);
    expect(paletteFits(Number.NaN)).toBe(false);
    expect(paletteFits(900)).toBe(true);
    // The column's content box: what the sheet's CSS 100% resolves against (the page sheet's inset at its foot taken off).
    expect(columnContentHeight({ height: 184 }, { paddingTop: '0px', paddingBottom: '4px' })).toBe(180);
    expect(columnContentHeight({ height: 200 }, { paddingTop: '2.5px', paddingBottom: '4px' })).toBe(193.5);
    expect(columnContentHeight({ height: 100 }, { paddingTop: '', paddingBottom: '' })).toBe(100);
    expect(paletteFits(columnContentHeight({ height: PALETTE_SHEET_MIN_HEIGHT + 3 }, { paddingTop: '0px', paddingBottom: '4px' }))).toBe(false);
    // A tab entering HTML fullscreen (either phase) closes it.
    expect(closesForFullscreen(undefined)).toBe(false);
    expect(closesForFullscreen({ fullscreen: null })).toBe(false);
    expect(closesForFullscreen({ fullscreen: 'notice' })).toBe(true);
    expect(closesForFullscreen({ fullscreen: 'full' })).toBe(true);
  });
});
