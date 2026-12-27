// Spec: specs/design-tokens.spec.ts (TAILWIND_FENCE, BASE_UI_ALLOWED_IMPORTS, VENDORED_COMPONENTS, VENDORED_CONTROL_STATES, SIGNAL_TOKENS, LEGACY_TOKEN_MIGRATION, CONTRAST_PAIRS, GRAPHICS_ONLY_COLOURS, SIGNAL_SURFACES, BASE_TYPE, TEXT_TYPE_RULES, HEX_COLOUR_RATCHET, HOVER_OVERLAYS_SKIP_PRESSED, PRESSED_EDGES, STATE_EDGES, TAB_STRIP, FIELD_EDGES, DISABLED_CONTROLS, FADES_SPARE_FOCUS, PASS_CHECK, LoadsBefore, CASCADE_CONTEXTS)
// Acceptance: specs/design-tokens.feature.md
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'tailwindcss';
import { expect, test } from 'vitest';
import {
  BASE_TYPE,
  BUNDLED_FONTS,
  CASCADE_CONTEXTS,
  CONTRAST_PAIRS,
  DISABLED_CONTROLS,
  DISABLED_INK,
  FADES_SPARE_FOCUS,
  FIELD_EDGES,
  FONTS_STYLESHEET,
  FOCUS_RING_RULES,
  FORCED_COLOURS_BUSY,
  FORCED_COLOURS_KEPT,
  FORCED_COLOURS_PRESSED,
  NARROW_PANEL_FITS,
  PROJECTS_SHEET_NARROW,
  FORCED_COLOURS_SYSTEM_COLOURS,
  GRAPHICS_ONLY_COLOURS,
  HOVER_OVERLAYS_SKIP_PRESSED,
  HEX_COLOUR_RATCHET,
  LEGACY_TOKEN_MIGRATION,
  PASS_CHECK,
  PRESSED_EDGES,
  STATE_EDGES,
  SIGNAL_NAMES_WITH_LEGACY_VALUES,
  SIGNAL_SURFACES,
  SIGNAL_TOKENS,
  TAB_STRIP,
  TAILWIND_FENCE,
  BASE_UI_ALLOWED_IMPORTS,
  VENDORED_COMPONENTS,
  VENDORED_CONTROL_STATES,
  TEXT_COLOUR_RULES,
  TEXT_TYPE_RULES,
  THEMED_SIGNAL_GROUPS,
  TOKENS_STYLESHEET,
  type CascadeContext,
  type ContrastPair,
  type DisabledControl,
  type FieldEdge,
  type FocusRingRule,
  type ForcedColoursBusy,
  type ForcedColoursPressed,
  type HoverSkipsPressed,
  type LegacyTokenMigration,
  type LoadsBefore,
  type NarrowPanelFit,
  type PressedEdge,
  type StateEdge,
  type SignalSurface,
  type TextColourRule,
  type TextTypeRule,
  type VendoredComponent,
  type SignalToken,
  type SignalTokenGroup,
} from '@app/specs/design-tokens.spec';
import { SIDEBAR_PANEL_WIDTH, SIDEBAR_RAIL_NAMED_WIDTH, SIDEBAR_RAIL_WIDTH } from '@app/specs/seo-sidebar.spec';
import { TAB_TRACK } from '@app/specs/tabs.spec';
import { PAGE_FRAME } from '@app/specs/workspace-layout.spec';

const RENDERER = fileURLToPath(new URL('../renderer/', import.meta.url));
const texts = new Map<string, string>();
/** A renderer file's text, read once (the same string, so `parse` and `selectorIndex` below find it again). */
const read = (relative: string) => {
  if (!texts.has(relative)) texts.set(relative, readFileSync(`${RENDERER}${relative}`, 'utf8'));
  return texts.get(relative)!;
};
/** An entry's cascade: its stylesheet, then each stylesheet that loads after it (`loadsBefore`), as one.
 * Memoized, so the same string (and its parse, below) is reused across entries. */
const cascades = new Map<string, string>();
const cascade = (entry: { readonly stylesheet: string } & LoadsBefore) => {
  const names = [entry.stylesheet, ...(entry.loadsBefore ?? [])];
  const key = names.join('\n');
  if (!cascades.has(key)) cascades.set(key, names.map(read).join('\n'));
  return cascades.get(key)!;
};

/** Every file under the renderer, relative to it. */
const RENDERER_FILES = (readdirSync(RENDERER, { recursive: true }) as string[]).map((name) => name.replaceAll('\\', '/')).sort();
/** Every stylesheet under the renderer, relative to it. */
const STYLESHEETS = RENDERER_FILES.filter((name) => name.endsWith('.css'));
/** The renderer's sources: its stylesheets, its scripts and its page (inline styles can read a token too). */
const RENDERER_SOURCES = RENDERER_FILES.filter((name) => /\.(css|tsx?|html)$/.test(name));
const MIGRATION: readonly LegacyTokenMigration[] = LEGACY_TOKEN_MIGRATION;
const REMOVED: readonly string[] = MIGRATION.filter((row) => row.removed === true).map((row) => row.legacy);

const DARK = ':root[data-theme="dark"]';
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
/** Words after which a `/` starts a regex literal, not a division. */
const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
/** A character code of an identifier or number: `[0-9A-Za-z_$]`. */
const isWordCode = (c: number) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36;
const isSpaceCode = (c: number) => c === 32 || c === 9 || c === 10 || c === 13;

/**
 * A script without its comments: `//` and block comments outside string, template and regex literals. One
 * linear pass by character code: the text between comments is copied by slice, a word is looked at only
 * where it ends. A backslash in a literal escapes the next character; a `/` starts a regex literal where an
 * expression can begin (after an operator, a bracket, a comma, `return`, … or at the start), never after a
 * value (`a / b`). Template literals nest through `${…}`, whose braces are counted.
 */
function stripScriptComments(text: string): string {
  const pieces: string[] = [];
  const n = text.length;
  /** Where the text not yet copied starts. */
  let kept = 0;
  /** The open quote's character code; 0 in code. */
  let quote = 0;
  /** The open `{` count of each `${…}` we are inside, innermost last. */
  const expressions: number[] = [];
  /** Whether a `/` here starts a regex literal (the last code token was not a value). */
  let regexAllowed = true;
  /** Where the word being read starts; -1 outside a word. */
  let wordStart = -1;
  for (let i = 0; i < n; i += 1) {
    const c = text.charCodeAt(i);
    if (quote !== 0) {
      if (c === 92) i += 1;
      else if (quote === 96 && c === 36 && text.charCodeAt(i + 1) === 123) {
        i += 1;
        expressions.push(0);
        quote = 0;
        regexAllowed = true;
      } else if (c === quote) quote = 0;
      continue;
    }
    if (wordStart !== -1 && !isWordCode(c)) {
      // A word ends: a `/` after it divides, unless it is a keyword.
      regexAllowed = REGEX_AFTER_WORD.has(text.slice(wordStart, i));
      wordStart = -1;
    }
    if (c === 47) {
      const next = text.charCodeAt(i + 1);
      if (next === 47 || next === 42) {
        // A comment: copy what came before it, skip it (a line comment keeps its newline).
        pieces.push(text.slice(kept, i));
        let end: number;
        if (next === 47) {
          end = text.indexOf('\n', i);
          if (end === -1) end = n;
        } else {
          end = text.indexOf('*/', i + 2);
          end = end === -1 ? n : end + 2;
        }
        kept = end;
        i = end - 1;
        continue;
      }
      if (regexAllowed) {
        // A regex literal, to its closing `/` outside a character class.
        let j = i + 1;
        let inClass = false;
        for (; j < n; j += 1) {
          const d = text.charCodeAt(j);
          if (d === 10) break;
          if (d === 92) j += 1;
          else if (d === 91) inClass = true;
          else if (d === 93) inClass = false;
          else if (d === 47 && !inClass) break;
        }
        i = j;
        regexAllowed = false;
        continue;
      }
      regexAllowed = true;
      continue;
    }
    if (c === 39 || c === 34 || c === 96) {
      quote = c;
      regexAllowed = false;
      continue;
    }
    if (expressions.length > 0 && c === 125 && expressions[expressions.length - 1] === 0) {
      // The end of a template's `${…}`: back in its text.
      expressions.pop();
      quote = 96;
      continue;
    }
    if (expressions.length > 0 && c === 123) expressions[expressions.length - 1]! += 1;
    else if (expressions.length > 0 && c === 125) expressions[expressions.length - 1]! -= 1;
    if (isWordCode(c)) {
      if (wordStart === -1) wordStart = i;
    } else if (c === 41 || c === 93) regexAllowed = false;
    else if (!isSpaceCode(c)) regexAllowed = true;
  }
  pieces.push(text.slice(kept));
  return pieces.join('');
}

/** A source without its comments: a script's (`stripScriptComments`), a stylesheet's block comments, HTML comments. */
const stripSourceComments = (name: string, text: string) => {
  if (/\.tsx?$/.test(name)) return stripScriptComments(text);
  const blockless = stripComments(text);
  if (name.endsWith('.html')) return blockless.replace(/<!--[\s\S]*?-->/g, '');
  return blockless;
};
/** A renderer source without its comments, stripped once and reused. */
const strippedSources = new Map<string, string>();
const strippedSource = (file: string) => {
  if (!strippedSources.has(file)) strippedSources.set(file, stripSourceComments(file, read(file)));
  return strippedSources.get(file)!;
};

interface Declaration {
  /** The enclosing at-rule preludes and selectors, outermost first, whitespace collapsed. */
  readonly context: readonly string[];
  readonly property: string;
  readonly value: string;
  /** The index (in `blocks`) of the block that holds it. */
  readonly block: number;
}

/** `parseOnce`, memoised by the stylesheet's text: the cascade checks resolve hundreds of properties over
 * the same stylesheets, and parsing styles.css for each one outgrew the test timeout on slow runners. Every
 * caller only reads the result. */
const PARSED = new Map<string, { declarations: Declaration[]; blocks: string[][] }>();
function parse(css: string): { declarations: Declaration[]; blocks: string[][] } {
  let parsed = PARSED.get(css);
  if (parsed === undefined) {
    parsed = parseOnce(css);
    PARSED.set(css, parsed);
  }
  return parsed;
}

/** The declarations of `css`, each with its context, and the context of every block. (The
 * renderer's CSS has no braces or semicolons inside strings, so a brace walk is enough.) */
function parseOnce(css: string): { declarations: Declaration[]; blocks: string[][] } {
  const declarations: Declaration[] = [];
  const blocks: string[][] = [];
  const stack: string[] = [];
  const ids: number[] = [];
  let buffer = '';
  const flush = () => {
    const text = buffer.trim();
    const colon = text.indexOf(':');
    if (colon > 0) {
      declarations.push({ context: [...stack], property: text.slice(0, colon).trim(), value: text.slice(colon + 1).trim().replace(/\s+/g, ' '), block: ids.at(-1) ?? -1 });
    }
    buffer = '';
  };
  for (const ch of stripComments(css)) {
    if (ch === '{') {
      stack.push(buffer.trim().replace(/\s+/g, ' '));
      ids.push(blocks.length);
      blocks.push([...stack]);
      buffer = '';
    } else if (ch === '}') {
      flush();
      stack.pop();
      ids.pop();
    } else if (ch === ';') {
      flush();
    } else {
      buffer += ch;
    }
  }
  return { declarations, blocks };
}

const customProperties = (css: string) => parse(css).declarations.filter((d) => d.property.startsWith('--'));

/** Whether a selector list may target the document element: a selector that starts with `:root` or
 * `html` (`html.dark`, `:root[data-theme]`, `:where(:root)`, … too; a descendant of it counts as
 * well, which is stricter than needed). */
const onRoot = (selectors: string) =>
  selectors.split(',').some((s) => /^(?::(?:where|is)\(\s*)?(?::root|html)(?![\w-])/.test(s.trim()));

const TOKENS_CSS = parse(read(TOKENS_STYLESHEET));
const TOKENS = TOKENS_CSS.declarations;
const inContext = (context: readonly string[]) =>
  new Map(TOKENS.filter((d) => d.context.join(' > ') === context.join(' > ')).map((d) => [d.property, d.value]));
const LIGHT = inContext([':root']);
const DARK_VALUES = inContext([DARK]);
const GROUPS = Object.entries(SIGNAL_TOKENS) as [SignalTokenGroup, readonly SignalToken[]][];
const SIGNAL_NAMES = new Set<string>(GROUPS.flatMap(([, tokens]) => tokens.map((token) => token.name)));

/** An sRGB colour, channels 0–255, alpha 0–1. */
type Rgba = readonly [r: number, g: number, b: number, a: number];

/** `#rgb`, `#rrggbb` or `rgb(r g b / a)` (the notations `tokens.css` uses for colours). */
function parseColour(value: string): Rgba {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value)?.[1];
  if (hex !== undefined) {
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)).concat(1) as unknown as Rgba;
  }
  const rgb = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+)\s*)?\)$/.exec(value);
  if (rgb !== null) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), rgb[4] === undefined ? 1 : Number(rgb[4])];
  throw new Error(`not a colour: ${value}`);
}

/** `top` laid over the opaque `bottom` (source-over). */
const composite = (top: Rgba, bottom: Rgba): Rgba =>
  [0, 1, 2].map((i) => (top[i] ?? 0) * top[3] + (bottom[i] ?? 0) * (1 - top[3])).concat(1) as unknown as Rgba;

/** WCAG 2.x relative luminance of an opaque colour. */
function luminance([r, g, b]: Rgba): number {
  const lin = (channel: number) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG 2.x contrast ratio of two opaque colours (1–21). */
function contrastRatio(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Each theme's declared values: dark is light with the dark block's overrides. */
const THEMES = { light: LIGHT, dark: new Map([...LIGHT, ...DARK_VALUES]) };
const THEME_NAMES = ['light', 'dark'] as const;
const CONTEXTS: readonly CascadeContext[] = CASCADE_CONTEXTS;
/** Every state a cascade check resolves in: each theme in each `CASCADE_CONTEXTS` state, labelled for messages. */
const STATES = THEME_NAMES.flatMap((theme) => CONTEXTS.map((context) => ({ theme, context, state: context.name === 'default' ? theme : `${theme}, ${context.name}` })));

/** A token's colour in a theme, following `var()` references in the same theme. */
function colourIn(theme: keyof typeof THEMES, name: string): Rgba {
  const values = THEMES[theme];
  const seen = new Set<string>();
  for (let current = name; ; ) {
    if (seen.has(current)) throw new Error(`${name}: var() cycle through ${current} (${theme})`);
    seen.add(current);
    const raw = values.get(current);
    if (raw === undefined) throw new Error(`${name}: ${current} is not declared (${theme})`);
    const ref = /^var\((--[\w-]+)\)$/.exec(raw)?.[1];
    if (ref === undefined) return parseColour(raw);
    current = ref;
  }
}

test('tokens-stylesheet-holds-only-root-tokens', () => {
  expect(STYLESHEETS).toContain(TOKENS_STYLESHEET);
  // tokens.css has :root blocks only, light or dark (no other selector, no other at-rule), and they
  // hold custom properties only.
  for (const block of TOKENS_CSS.blocks) expect([[':root'], [DARK]], block.join(' > ')).toContainEqual(block);
  for (const d of TOKENS) {
    expect(d.property, d.property).toMatch(/^--/);
    expect([[':root'], [DARK]], `${d.property} in ${d.context.join(' > ')}`).toContainEqual(d.context);
  }
  // Nothing declared twice in one context (a later duplicate would silently win).
  const seen = new Set<string>();
  for (const d of TOKENS) {
    const key = `${d.context.join(' > ')} ${d.property}`;
    expect(seen.has(key), key).toBe(false);
    seen.add(key);
  }
  // A dark value only ever overrides a light one.
  for (const name of DARK_VALUES.keys()) expect(LIGHT.has(name), name).toBe(true);
});

test('signal-tokens-are-defined', () => {
  const themed = new Set<SignalTokenGroup>(THEMED_SIGNAL_GROUPS);
  for (const [group, tokens] of GROUPS) {
    for (const token of tokens) {
      const label = `${group} ${token.name}`;
      expect(LIGHT.has(token.name), label).toBe(true);
      if (themed.has(group)) {
        expect(token.dark, label).toBeDefined();
        expect(DARK_VALUES.has(token.name), `${label} (dark)`).toBe(true);
      } else {
        expect(token.dark, label).toBeUndefined();
        expect(DARK_VALUES.has(token.name), `${label} (dark)`).toBe(false);
      }
      // Every Signal token carries exactly its Signal value, the shared names included.
      expect(LIGHT.get(token.name), label).toBe(token.light);
      if (token.dark !== undefined) expect(DARK_VALUES.get(token.name), `${label} (dark)`).toBe(token.dark);
    }
  }
  // The shared names are Signal tokens; `--icon` (the old icon colour, `removed`) is not: the size is `--icon-size`.
  for (const name of SIGNAL_NAMES_WITH_LEGACY_VALUES) expect(SIGNAL_NAMES.has(name), name).toBe(true);
  expect(SIGNAL_NAMES.has('--icon')).toBe(false);
  expect(REMOVED).toContain('--icon');
});

test('legacy-tokens-are-defined', () => {
  const legacy: string[] = LEGACY_TOKEN_MIGRATION.map((row) => row.legacy);
  expect(legacy).toHaveLength(89);
  expect(new Set(legacy).size).toBe(legacy.length);
  for (const name of legacy) if (!REMOVED.includes(name)) expect(LIGHT.has(name), name).toBe(true);
  // tokens.css holds the legacy names and the Signal vocabulary, nothing else.
  for (const name of LIGHT.keys()) expect(legacy.includes(name) || SIGNAL_NAMES.has(name), name).toBe(true);
  // Every replacement named is a Signal token (`--text-*` is the type scale).
  for (const row of LEGACY_TOKEN_MIGRATION) {
    if (row.signal === null) continue;
    if (row.signal === '--text-*') expect(row.legacy).toBe('--font-ui');
    else expect(SIGNAL_NAMES.has(row.signal), `${row.legacy} -> ${row.signal}`).toBe(true);
  }
});

test('removed-legacy-tokens-are-gone', () => {
  // The search's comment stripper: a script's comments go, its string, template and regex literals stay.
  const stripped = (text: string) => stripSourceComments('fixture.ts', text);
  expect(stripped("const s = 'a//b var(--bg-chrome)';"), 'a // inside a string').toContain('var(--bg-chrome)');
  expect(stripped('const s = "a//b var(--bg-chrome)";'), 'a // inside a double-quoted string').toContain('var(--bg-chrome)');
  expect(stripped('const s = `a//b ${x} var(--bg-chrome)`;'), 'a // inside a template literal').toContain('var(--bg-chrome)');
  expect(stripped("const u = 'https://x'; const v = 'var(--bg-chrome)';"), 'a URL before a read').toContain('var(--bg-chrome)');
  expect(stripped('const r = /https?:\\/\\//; const v = "var(--bg-chrome)";'), 'a regex literal holding //').toContain('var(--bg-chrome)');
  expect(stripped('const r = /[\'"]/; const v = "var(--bg-chrome)"; // var(--gone)'), 'a quote inside a regex literal').toBe('const r = /[\'"]/; const v = "var(--bg-chrome)"; ');
  expect(stripped('x(); // var(--bg-chrome)\ny(); /* var(--bg-chrome) */ z();'), 'line and block comments').toBe('x(); \ny();  z();');
  expect(stripped("const s = `${'}'} // var(--gone)`; // var(--gone)"), 'a brace inside a template expression').toBe("const s = `${'}'} // var(--gone)`; ");
  // A removed row is a retired name, or an alias of another Signal token: never a self-alias (a Signal
  // token's own name) or a layout constant, which nothing replaces.
  for (const row of MIGRATION) {
    if (row.removed !== true) continue;
    if (row.kind === 'alias') {
      expect(row.signal, `${row.legacy} is a removed alias, so it names its Signal token`).not.toBeNull();
      expect(row.signal, `${row.legacy} is a removed alias, so not a self-alias`).not.toBe(row.legacy);
    } else {
      expect(row.kind, row.legacy).toBe('retire');
    }
    expect(SIGNAL_NAMES.has(row.legacy), `${row.legacy} is removed, so not a Signal token`).toBe(false);
  }
  // The command palette's surface PR removed its retired names (the rollout only ever adds to this).
  expect(REMOVED).toEqual(expect.arrayContaining(['--palette-edge', '--palette-shadow', '--palette-sheet', '--palette-row-active', '--palette-hit', '--palette-kbd-bg', '--palette-kbd-edge']));
  // The new-tab view's surface PR.
  expect(REMOVED).toEqual(expect.arrayContaining(['--start-mark', '--start-glow', '--jump-tile-edge', '--jump-monogram-bg']));
  // So did the agent panel's.
  expect(REMOVED).toEqual(expect.arrayContaining(['--agent-edge', '--agent-user', '--agent-code-bg', '--agent-approval-edge', '--agent-approval-bg']));
  // And Settings and Help's.
  expect(REMOVED).toEqual(expect.arrayContaining(['--settings-switch-off']));
  // And the SEO sidebar's frame (its skeleton's names; the panels still read the other --seo-* names).
  expect(REMOVED).toEqual(expect.arrayContaining(['--seo-skeleton', '--seo-skeleton-shine']));
  // And Content's (its result preview's retired --serp-* names; --serp-card and --serp-text are aliases).
  expect(REMOVED).toEqual(expect.arrayContaining(['--serp-title', '--serp-path', '--serp-glyph', '--serp-glyph-mark']));
  // And the panel stylesheets' (Search Console's chart grid).
  expect(REMOVED).toEqual(expect.arrayContaining(['--gsc-grid']));
  // And the cleanup's: the retired names no rule read any more, the aliases no rule read, and the aliases
  // whose readers (their own surface's) moved to their Signal token.
  expect(REMOVED).toEqual(
    expect.arrayContaining(['--radius-control', '--radius-field', '--icon', '--bg-chrome-edge', '--border-field', '--shadow-card', '--caution', '--info-tone', '--seo-card-edge']),
  );
  expect(REMOVED).toEqual(expect.arrayContaining(['--bg-field', '--seo-bg', '--seo-card', '--seo-track', '--serp-card', '--serp-text', '--gsc-line', '--gsc-axis']));
  expect(REMOVED).toEqual(expect.arrayContaining(['--bg-chrome', '--palette-bg', '--jump-tile-bg', '--agent-card']));
  // And the base face's: the body's system face, and the three aliases the workspace's sheets read.
  expect(REMOVED).toEqual(expect.arrayContaining(['--font-ui', '--bg-page', '--agent-bg', '--seo-rail-width']));
  // And the agent toggle's: the collapsed agent's rail went (its toggle is the chrome row's).
  expect(REMOVED).toEqual(expect.arrayContaining(['--agent-rail-width']));
  // What is left declared: the Signal tokens' own names, the layout constants and the sidebar's dragged width.
  for (const row of MIGRATION) {
    if (row.removed === true) continue;
    expect(row.kind === 'alias' && (row.signal === row.legacy || row.signal === null || row.legacy === '--seo-panel-width'), `${row.legacy} is still declared`).toBe(true);
  }
  // The sources searched below hold the renderer's scripts too (an inline style or a setProperty can read a token).
  for (const kind of ['.css', '.ts', '.tsx', '.html']) expect(RENDERER_SOURCES.some((name) => name.endsWith(kind)), kind).toBe(true);
  for (const name of REMOVED) {
    expect(LIGHT.has(name), `${name} (light)`).toBe(false);
    expect(DARK_VALUES.has(name), `${name} (dark)`).toBe(false);
    // `--palette-sheet` must not match `--palette-sheet-height`.
    const mention = new RegExp(`${name}(?![\\w-])`);
    for (const file of RENDERER_SOURCES) expect(mention.test(strippedSource(file)), `${file} mentions ${name}`).toBe(false);
  }
});

test('legacy-token-values-are-pinned', () => {
  // Every change to a legacy value is on purpose: the foundation pinned main's values before Signal,
  // and the values step re-pointed the aliases and swapped the shared names (its diff lists each).
  const pick = (values: Map<string, string>) =>
    Object.fromEntries(LEGACY_TOKEN_MIGRATION.filter((row) => values.has(row.legacy)).map((row) => [row.legacy, values.get(row.legacy)]));
  expect({ light: pick(LIGHT), dark: pick(DARK_VALUES) }).toMatchSnapshot();
});

test('legacy-aliases-point-at-signal-tokens', () => {
  for (const row of MIGRATION) {
    if (row.kind !== 'alias' || row.signal === null || row.removed === true) continue;
    if (row.signal === row.legacy) continue; // a self-alias: signal-tokens-are-defined checks its value
    // One light declaration, exactly var(<signal>); dark follows the Signal token's own dark value.
    expect(LIGHT.get(row.legacy), row.legacy).toBe(`var(${row.signal})`);
    expect(DARK_VALUES.has(row.legacy), `${row.legacy} (dark)`).toBe(false);
  }
  // The self-aliases are exactly the shared names.
  const selfAliases = LEGACY_TOKEN_MIGRATION.filter((row) => row.kind === 'alias' && row.signal === row.legacy).map((row) => row.legacy);
  expect([...selfAliases].sort()).toEqual([...SIGNAL_NAMES_WITH_LEGACY_VALUES].sort());
  // The sidebar's widths now come from Signal; they still match the layout constants in the sidebar spec.
  expect(LIGHT.get('--w-panel')).toBe(`${SIDEBAR_PANEL_WIDTH}px`);
  expect(LIGHT.get('--w-rail')).toBe(`${SIDEBAR_RAIL_WIDTH}px`);
  expect(LIGHT.get('--w-rail-named')).toBe(`${SIDEBAR_RAIL_NAMED_WIDTH}px`);
});

test('signal-contrast-meets-aa', () => {
  // The ratio helper against known values.
  expect(contrastRatio(parseColour('#000'), parseColour('#ffffff'))).toBeCloseTo(21, 5);
  expect(contrastRatio(parseColour('#777'), parseColour('#fff'))).toBeCloseTo(4.48, 2);
  expect(composite(parseColour('rgb(0 0 0 / 0.5)'), parseColour('#ffffff'))).toEqual([127.5, 127.5, 127.5, 1]);
  // A tint (color-mix with transparent) composites like the token at that opacity.
  expect(composite([0, 0, 0, 0.14], parseColour('#ffffff'))[0]).toBeCloseTo(219.3, 5);

  // The layers: a hovered row's translucent --bg-hover (`over`) on the opaque card (`under`); swapped, they fail.
  const hovered = { fg: '--accent-hover', bg: '--accent-soft', over: '--bg-hover', under: '--bg-surface', min: 4.5, why: 'fixture' } as const;
  for (const theme of THEME_NAMES) {
    expect(layerProblems(hovered, theme), `the hovered-row stack (${theme})`).toEqual([]);
    expect(layerProblems({ ...hovered, over: '--bg-surface', under: '--bg-hover' }, theme), `over and under swapped (${theme})`).not.toEqual([]);
    expect(layerProblems({ ...hovered, over: '--bg-surface', under: '--bg-sheet' }, theme), `an opaque over hides its under (${theme})`).not.toEqual([]);
  }

  const pairs: readonly ContrastPair[] = CONTRAST_PAIRS;
  expect(pairs.length).toBeGreaterThan(0);
  for (const theme of THEME_NAMES) {
    const colour = (name: string) => colourIn(theme, name);
    for (const pair of pairs) {
      const label = `${pair.fg} on ${pair.bg}${pair.over ? ` over ${pair.over}` : ''}${pair.under ? ` over ${pair.under}` : ''} (${theme})`;
      expect(layerProblems(pair, theme), label).toEqual([]);
      let bg = colour(pair.bg);
      if (pair.alpha !== undefined) bg = [bg[0], bg[1], bg[2], bg[3] * pair.alpha];
      if (bg[3] < 1) {
        let surface = colour(pair.over ?? pair.bg);
        // A translucent `over` (a hovered row's --bg-hover) lies on its opaque `under` first.
        if (pair.under !== undefined) surface = composite(surface, colour(pair.under));
        bg = composite(bg, surface);
      }
      const fg = composite(colour(pair.fg), bg);
      expect(contrastRatio(fg, bg), label).toBeGreaterThanOrEqual(pair.min);
    }
  }
});

/** What is wrong with `pair`'s layers in `theme`, before any compositing. */
function layerProblems(pair: ContrastPair, theme: (typeof THEME_NAMES)[number]): string[] {
  const colour = (name: string) => colourIn(theme, name);
  const problems: string[] = [];
  let bg = colour(pair.bg);
  if (pair.alpha !== undefined) bg = [bg[0], bg[1], bg[2], bg[3] * pair.alpha];
  if (bg[3] < 1 && pair.over === undefined) problems.push('a translucent background needs `over`');
  if (pair.under !== undefined) {
    // Checked before compositing (which always returns an opaque colour): `under` is opaque and `over`
    // translucent, or an opaque `over` would hide `under` and the stack would pass at its resting ratio.
    if (pair.over === undefined) problems.push('`under` needs `over`');
    if (colour(pair.under)[3] !== 1) problems.push('`under` must be opaque');
    if (pair.over !== undefined && colour(pair.over)[3] === 1) problems.push('`over` must be translucent when it has an `under`');
  } else if (bg[3] < 1 && pair.over !== undefined && colour(pair.over)[3] !== 1) {
    problems.push('`over` must be opaque (or translucent on an opaque `under`)');
  }
  return problems;
}

/** The properties that colour text. */
const TEXT_COLOUR_PROPERTIES = new Set(['color', '-webkit-text-fill-color']);

/**
 * The declarations of `css` that draw text in `name` (`GRAPHICS_ONLY_COLOURS`), each as `<context> {
 * <property>: <value> }`: a text-colour property whose value reads `name` anywhere (`var(`, optional
 * space, the name on a name boundary: `!important` and `color-mix()` included), or reads a custom
 * property this stylesheet sets, anywhere, to a value reading `name` (one level).
 */
function textColourReads(css: string, name: string): string[] {
  const reads = (value: string, token: string) => new RegExp(`var\\(\\s*${token}(?![\\w-])`).test(value);
  const { declarations } = parse(css);
  const carriers = [...new Set(declarations.filter((d) => d.property.startsWith('--') && reads(d.value, name)).map((d) => d.property))];
  return declarations
    .filter((d) => TEXT_COLOUR_PROPERTIES.has(d.property.toLowerCase()) && (reads(d.value, name) || carriers.some((carrier) => reads(d.value, carrier))))
    .map((d) => `${d.context.join(' > ')} { ${d.property}: ${d.value} }`);
}

test('graphics-only-colours-draw-no-text', () => {
  // The matcher itself: each of these draws text in --ok and must be caught ...
  const caught: Record<string, string> = {
    'a plain rule': '.x { color: var(--ok); }',
    'a rule in a nested @media': '@media (min-width: 1px) { .x { color: var(--ok); } }',
    'a rule in @supports': '@supports (display: grid) { .x { color: var(--ok); } }',
    'native nesting': '.x { .y { color: var(--ok); } }',
    'through a custom property set in the stylesheet': '.x { --tone: var(--ok); } .y { color: var(--tone); }',
    'var( with spaces': '.x { color: var( --ok ); }',
    '!important': '.x { color: var(--ok) !important; }',
    '-webkit-text-fill-color': '.x { -webkit-text-fill-color: var(--ok); }',
    'inside color-mix()': '.x { color: color-mix(in srgb, var(--ok) 95%, black); }',
  };
  for (const [label, css] of Object.entries(caught)) expect(textColourReads(css, '--ok'), label).not.toEqual([]);
  // ... and these draw no text in it: its -ink, a graphic's stroke or border, a property only a stroke reads.
  const passed: Record<string, string> = {
    'its -ink (a name boundary)': '.x { color: var(--ok-ink); }',
    'an icon drawn by stroke': '.x .icon { stroke: var(--ok); }',
    'a border': '.x { border-color: var(--ok); }',
    'a custom property only a stroke reads': '.x { --tone: var(--ok); } .x .icon { stroke: var(--tone); }',
  };
  for (const [label, css] of Object.entries(passed)) expect(textColourReads(css, '--ok'), label).toEqual([]);

  const pairs: readonly { fg: string; bg: string; min: number }[] = CONTRAST_PAIRS;
  expect(GRAPHICS_ONLY_COLOURS.length).toBeGreaterThan(0);
  for (const name of GRAPHICS_ONLY_COLOURS) {
    // Still under 4.5:1 as text on a card somewhere (else the entry is stale), and never a text pair.
    const ratios = THEME_NAMES.map((theme) => contrastRatio(colourIn(theme, name), colourIn(theme, '--bg-surface')));
    expect(Math.min(...ratios), `${name} on --bg-surface still misses 4.5:1 somewhere`).toBeLessThan(4.5);
    expect(pairs.some((p) => p.fg === name && p.min === 4.5), `${name} is a text pair in CONTRAST_PAIRS`).toBe(false);
    // No rule draws text in it.
    const uses = STYLESHEETS.flatMap((file) => textColourReads(read(file), name).map((use) => `${file}: ${use}`));
    expect(uses, `rules drawing text in ${name}`).toEqual([]);
  }
});

test('tab-strip-sets-tabs-off-the-strip', () => {
  // The edge: an opaque colour, its ink at its percent over its base, as PAGE_FRAME writes it.
  const { ink, percent, base } = TAB_STRIP.edge;
  expect(PAGE_FRAME.edgeColour).toBe(`color-mix(in srgb, var(${ink}) ${percent}%, var(${base}))`);
  expect(PAGE_FRAME.ring).toBe(`0 0 0 1px var(${PAGE_FRAME.edgeProperty})`);
  for (const theme of THEME_NAMES) {
    const strip = colourIn(theme, TAB_STRIP.strip);
    expect(strip[3], `${TAB_STRIP.strip} is opaque (${theme})`).toBe(1);
    const frame = colourIn(theme, TAB_STRIP.frame);
    expect(frame[3], `${TAB_STRIP.frame} is opaque (${theme})`).toBe(1);
    const inkColour = colourIn(theme, ink);
    expect(inkColour[3], `${ink} is opaque (${theme})`).toBe(1);
    const edge = composite([inkColour[0], inkColour[1], inkColour[2], percent / 100] as unknown as Rgba, colourIn(theme, base));
    // A hovered tab's fill, composited over the strip (it is translucent).
    const hover = composite(colourIn(theme, TAB_STRIP.hover), strip);
    expect(contrastRatio(edge, strip), `the edge on the strip (${theme})`).toBeGreaterThanOrEqual(TAB_STRIP.minEdgeOnStrip);
    expect(contrastRatio(edge, frame), `the edge on the frame (${theme})`).toBeGreaterThanOrEqual(TAB_STRIP.minEdgeOnFrame);
    expect(contrastRatio(hover, strip), `hovered tab on the strip (${theme})`).toBeGreaterThanOrEqual(TAB_STRIP.minHoverOnStrip);
    // The tabs lie on their track (chrome.css), a tint over the strip: a hovered tab is set off from that too.
    const track = composite(colourIn(theme, TAB_TRACK.fill), strip);
    expect(contrastRatio(composite(colourIn(theme, TAB_STRIP.hover), track), track), `hovered tab on the track (${theme})`).toBeGreaterThanOrEqual(TAB_STRIP.minHoverOnStrip);
    expect(contrastRatio(colourIn(theme, '--text'), colourIn(theme, TAB_STRIP.active))).toBeGreaterThanOrEqual(4.5);
    const css = read('styles.css');
    // The stylesheet draws those fills: the strip, the frame, a hovered and the active tab, and nothing on
    // the header, the tablist or a tab at rest.
    for (const context of CONTEXTS) {
      const at = (element: readonly string[], property: string) => resolveOnElement(css, element, property, theme, context);
      const state = `${theme}, ${context.name}`;
      expect(at(TAB_STRIP.stripElement, 'background'), `the strip's background (${state})`).toBe(`var(${TAB_STRIP.strip})`);
      expect(at(TAB_STRIP.stripElement, PAGE_FRAME.edgeProperty), `the edge's declaration (${state})`).toBe(PAGE_FRAME.edgeColour);
      expect(at(TAB_STRIP.frameElement, 'background'), `the frame's background (${state})`).toBe(`var(${TAB_STRIP.frame})`);
      expect(at(TAB_STRIP.hoveredTab, 'background-color'), `a hovered tab's fill (${state})`).toBe(`var(${TAB_STRIP.hover})`);
      expect(at(TAB_STRIP.hoveredTab, 'background-clip'), `a hovered tab's fill stays off the frame's edge (${state})`).toBe('padding-box');
      for (const element of [TAB_STRIP.activeTab, TAB_STRIP.activeTabHovered]) {
        expect(at(element, 'background-color'), `the active tab's fill, hovered or not (${state})`).toBe(`var(${TAB_STRIP.active})`);
        expect(at(element, 'border-color'), state).toBe(TAB_STRIP.activeBorder);
        expect(() => at(element, 'box-shadow')).toThrow('no box-shadow');
      }
      for (const element of TAB_STRIP.unfilled) {
        for (const property of ['background', 'background-color', 'background-image']) {
          expect(() => at(element, property), `${element.join(' + ')} sets no ${property} (${state})`).toThrow(`no ${property}`);
        }
      }
    }
    const forced = { name: 'forced colours', forced: true } as const;
    expect(resolveOnElement(css, ['.tab'], 'border-color', theme, forced)).toBe('Canvas');
    expect(resolveOnElement(css, ['.tab', ".tab[data-active='true']"], 'border-color', theme, forced)).toBe(TAB_STRIP.activeBorder);
  }
});

/** `text` without each `:where(…)` (parentheses balanced): it adds no specificity. */
function withoutWhere(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; ) {
    if (text.startsWith(':where(', i)) {
      let depth = 0;
      let j = i + ':where'.length;
      do {
        if (text[j] === '(') depth += 1;
        else if (text[j] === ')') depth -= 1;
        j += 1;
      } while (depth > 0 && j < text.length);
      i = j;
    } else {
      out += text[i];
      i += 1;
    }
  }
  return out;
}

/** A selector list split at its top-level commas (never inside `:not(a, b)` or `:where(…)`). */
function splitSelectors(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of list) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  return [...parts, current];
}


/** A selector's specificity as one number (ids aside: the renderer's rules use none; `:where()` adds none). */
function specificity(raw: string): number {
  const selector = withoutWhere(raw);
  const classes = selector.match(/\.[\w-]+|\[[^\]]+\]|(?<!:):(?!not\(|is\(|where\()[\w-]+/g)?.length ?? 0;
  const types = selector.replace(/\[[^\]]+\]|\([^)]*\)/g, '').match(/(?:^|[\s>+~])[a-z][\w-]*/gi)?.length ?? 0;
  return classes * 1000 + types;
}

/** `@media (forced-colors: active)`, as the parser writes the at-rule. */
const FORCED_COLOURS_MEDIA = /^@media\s*\(\s*forced-colors\s*:\s*active\s*\)$/;

/** A cascade check's state besides its theme: a `CASCADE_CONTEXTS` state, and whether forced colours are on. */
interface ResolveOptions extends Partial<CascadeContext> {
  readonly forced?: boolean;
}

/** An upper-bound width condition: `(max-width: 760px)`, `(width < 298px)`, `(width <= 300px)`. */
const UPPER_WIDTH = /^\(\s*(?:max-width\s*:|width\s*<=?)\s*\d+(?:\.\d+)?px\s*\)$/;
/** An upper-bound height condition on a container: `(height < 200px)`. */
const UPPER_HEIGHT = /^\(\s*(?:max-height\s*:|height\s*<=?)\s*\d+(?:\.\d+)?px\s*\)$/;
const narrowIn = (options: ResolveOptions, name: string) => (options.narrow ?? []).includes(name) || (options.narrow ?? []).includes('*');

/** Whether one `@media` feature (or media type) holds in `theme` and `options`; throws on one the checks can't apply. */
function mediaFeatureApplies(feature: string, prelude: string, theme: 'light' | 'dark', options: ResolveOptions): boolean {
  if (feature === 'screen' || feature === 'all') return true;
  const [, name, value] = /^\(\s*([a-z-]+)\s*:\s*([a-z-]+)\s*\)$/.exec(feature) ?? [];
  if (name === 'prefers-color-scheme' && (value === 'dark' || value === 'light')) return theme === value;
  if (name === 'forced-colors' && (value === 'active' || value === 'none')) return (options.forced === true) === (value === 'active');
  if (name === 'prefers-reduced-motion' && (value === 'reduce' || value === 'no-preference')) return (options.reducedMotion === true) === (value === 'reduce');
  if (UPPER_WIDTH.test(feature)) return narrowIn(options, 'viewport');
  throw new Error(`the cascade check can't apply ${prelude}`);
}

/**
 * Whether the block of the at-rule `prelude` (as the parser writes it) applies in `theme` and `options`
 * (`CascadeContext`): the dark, forced-colours and reduced-motion blocks by the state; an upper-bound width
 * when its container (or the viewport) is narrow, an upper-bound container height when it is short
 * (`devtools:short`); `@supports` unless `not`; `@keyframes` never. Anything
 * else throws, so no rule is skipped unread.
 */
function atRuleApplies(prelude: string, theme: 'light' | 'dark', options: ResolveOptions): boolean {
  if (/^@keyframes\s/.test(prelude)) return false;
  const media = /^@media\s+(.+)$/.exec(prelude)?.[1];
  if (media !== undefined) {
    if (/,|^not\b|\s(?:or|not|only)\s/.test(media)) throw new Error(`the cascade check can't apply ${prelude}`);
    // Every feature is read (so an unknown one throws even after one that fails), then all must hold.
    return media.split(/\s+and\s+/).map((feature) => mediaFeatureApplies(feature.trim(), prelude, theme, options)).every(Boolean);
  }
  const supports = /^@supports\s+(.+)$/.exec(prelude)?.[1];
  if (supports !== undefined) {
    // One declaration in parentheses, or a leading `not` before one: nothing else (`and`, `or`, a `not` inside, `selector()`).
    const [, negated, group] = /^(not\s+)?(\(.*\))$/.exec(supports) ?? [];
    if (group !== undefined && oneGroup(group) && /^\(\s*[a-z-]+\s*:/i.test(group)) return negated === undefined;
    throw new Error(`the cascade check can't apply ${prelude}`);
  }
  const [, container, condition] = /^@container\s+([a-z][\w-]*)\s+(\(.+\))$/i.exec(prelude) ?? [];
  // `not`, `and`, `or` and `none` are never a container's name: `@container not (…)` is a condition.
  if (container !== undefined && !CONTAINER_KEYWORDS.has(container.toLowerCase())) {
    if (UPPER_WIDTH.test(condition!)) return narrowIn(options, container);
    if (UPPER_HEIGHT.test(condition!)) return narrowIn(options, `${container}:short`);
  }
  throw new Error(`the cascade check can't apply ${prelude}`);
}

/** Words a `@container` prelude can start with that are not a container's name. */
const CONTAINER_KEYWORDS = new Set(['not', 'and', 'or', 'none']);

/** Whether `text`, which starts with `(` and ends with `)`, is one parenthesised group (not `(a) and (b)`). */
function oneGroup(text: string): boolean {
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') depth -= 1;
    if (depth === 0 && i < text.length - 1) return false;
  }
  return depth === 0;
}

/** A declaration's context as the cascade reads it: its rule's selectors, native nesting resolved (`&` replaced
 * by each parent selector, or a descendant of it with no `&`), and the at-rules around it, outermost first.
 * No selectors: an at-rule's own descriptors (`@font-face`), never an element's. */
function nestedContext(context: readonly string[]): { selectors: string[]; conditions: string[] } {
  let selectors: string[] = [];
  let nested = false;
  const conditions: string[] = [];
  for (const level of context) {
    // Under a parent that is a selector list, a nested rule (or at-rule) takes `:is()` of the whole list: its
    // highest specificity, and an `&` matching any member. Not modelled: refused.
    if (nested && selectors.length > 1) throw new Error(`the cascade check can't apply nesting under the selector list ${context.filter((l) => !l.startsWith('@')).at(0)}`);
    if (level.startsWith('@')) {
      conditions.push(level);
      continue;
    }
    const parts = splitSelectors(level).map((s) => s.replace(/\s+/g, ' ').trim());
    // An `&` inside a quoted string is text, not the parent: refused rather than replaced.
    if (nested && parts.some((part) => part.includes('&') && part.replace(/'[^']*'|"[^"]*"/g, '').split('&').length !== part.split('&').length)) {
      throw new Error(`the cascade check can't apply an & inside a string in ${level}`);
    }
    selectors = nested ? selectors.flatMap((parent) => parts.map((part) => (part.includes('&') ? part.replaceAll('&', parent) : `${parent} ${part}`))) : parts;
    nested = true;
  }
  return { selectors, conditions };
}

/** Throws if a block of `css` holding a rule is one the cascade checks can't apply in `theme` and `options`. */
function cascadeBlocksApply(css: string, theme: 'light' | 'dark', options: ResolveOptions): void {
  for (const preludes of new Set(parse(css).declarations.map((d) => nestedContext(d.context)).filter((c) => c.selectors.length > 0).map((c) => c.conditions.join('\n')))) {
    for (const prelude of preludes.split('\n').filter(Boolean)) atRuleApplies(prelude, theme, options);
  }
}

/** `css`'s declarations by each selector of their rule's list (normalized, nesting resolved), with their source
 * order and the at-rules around the rule: built once per stylesheet text, for `resolveOnElement`. */
interface IndexedDeclaration {
  readonly order: number;
  /** The levels around the rule as written (at-rules and, nested, parent selectors), outermost first. */
  readonly outer: readonly string[];
  readonly conditions: readonly string[];
  readonly property: string;
  readonly value: string;
}
const SELECTOR_INDEX = new Map<string, Map<string, IndexedDeclaration[]>>();
function selectorIndex(css: string): Map<string, IndexedDeclaration[]> {
  let index = SELECTOR_INDEX.get(css);
  if (index === undefined) {
    const built = new Map<string, IndexedDeclaration[]>();
    parse(css).declarations.forEach((d, order) => {
      const { selectors, conditions } = nestedContext(d.context);
      const entry = { order, outer: d.context.slice(0, -1), conditions, property: d.property, value: d.value };
      for (const selector of new Set(selectors)) {
        const list = built.get(selector);
        if (list === undefined) built.set(selector, [entry]);
        else list.push(entry);
      }
    });
    index = built;
    SELECTOR_INDEX.set(css, index);
  }
  return index;
}

/** The longhands a `font` shorthand sets (and so resets when it doesn't name them). */
const FONT_LONGHANDS = ['font-family', 'font-size', 'font-style', 'font-variant', 'font-weight', 'font-stretch', 'line-height'];

/**
 * The value `property` resolves to for an element matching exactly the selectors `element` in `css`:
 * rules whose selector list holds one of them (nesting resolved), at the top level or in at-rules that all
 * apply in `theme` and `options` (`atRuleApplies`: the dark block in dark, the forced-colours block with
 * `forced`, a reduced-motion or width block in the `CASCADE_CONTEXTS` state that asks for it), ordered by
 * specificity then source order; custom properties set by those rules followed through `var()`. Returns the
 * final value (a `var(--token)` that the element itself does not set).
 */
function resolveOnElement(css: string, element: readonly string[], property: string, theme: 'light' | 'dark', options: ResolveOptions = {}): string {
  const wanted = new Set(element.map((s) => s.replace(/\s+/g, ' ').trim()));
  // Each declaration once, at the highest specificity among the wanted selectors of its list.
  const byOrder = new Map<number, { order: number; spec: number; property: string; value: string }>();
  const index = selectorIndex(css);
  for (const selector of wanted) {
    for (const d of index.get(selector) ?? []) {
      if (!d.conditions.map((prelude) => atRuleApplies(prelude, theme, options)).every(Boolean)) continue;
      const spec = specificity(selector);
      const seen = byOrder.get(d.order);
      if (seen === undefined || spec > seen.spec) byOrder.set(d.order, { order: d.order, spec, property: d.property, value: d.value });
    }
  }
  const matched = [...byOrder.values()];
  matched.sort((a, b) => a.spec - b.spec || a.order - b.order);
  const own = new Map<string, string>();
  for (const m of matched) {
    // A `font` shorthand resets the longhands it covers: a weight or style set before it is gone.
    if (m.property === 'font') for (const longhand of FONT_LONGHANDS) own.delete(longhand);
    own.set(m.property, m.value);
    // A `border` shorthand sets `border-color` too (its colour is its last word here: `1px solid transparent`),
    // and its width and style (the words that are a length or a style keyword; unset ones reset to 0 / none).
    if (m.property === 'border') {
      const words = m.value.split(' ');
      own.set('border-color', words.at(-1) ?? '');
      own.set('border-width', words.find((w) => /^-?\d*\.?\d+(?:px|em|rem)?$/.test(w)) ?? '0');
      own.set('border-style', words.find((w) => /^(?:none|hidden|solid|dashed|dotted|double|groove|ridge|inset|outset)$/.test(w)) ?? 'none');
    }
  }
  let value = own.get(property);
  if (value === undefined) throw new Error(`${element.join(' + ')}: no ${property} (${theme})`);
  const seen = new Set<string>();
  for (let ref = /^var\((--[\w-]+)\)$/.exec(value)?.[1]; ref !== undefined && own.has(ref); ref = /^var\((--[\w-]+)\)$/.exec(value)?.[1]) {
    if (seen.has(ref)) throw new Error(`${element.join(' + ')}: var() cycle through ${ref}`);
    seen.add(ref);
    value = own.get(ref)!;
  }
  return value;
}

test('cascade-checks-read-every-at-rule', () => {
  const at = (css: string, element: readonly string[], property: string, options: ResolveOptions = {}, theme: 'light' | 'dark' = 'light') =>
    resolveOnElement(css, element, property, theme, options);
  const base = '.a { color: var(--base); }';
  // Reduced motion: only when asked.
  const motion = `${base} @media (prefers-reduced-motion: reduce) { .a { color: var(--still); } }`;
  expect(at(motion, ['.a'], 'color')).toBe('var(--base)');
  expect(at(motion, ['.a'], 'color', { reducedMotion: true })).toBe('var(--still)');
  expect(at(`${base} @media (prefers-reduced-motion: no-preference) { .a { color: var(--moving); } }`, ['.a'], 'color')).toBe('var(--moving)');
  // A viewport width: only with the viewport narrow.
  const wide = `${base} @media (max-width: 760px) { .a { color: var(--narrow); } }`;
  expect(at(wide, ['.a'], 'color')).toBe('var(--base)');
  expect(at(wide, ['.a'], 'color', { narrow: ['seo-panel'] })).toBe('var(--base)');
  expect(at(wide, ['.a'], 'color', { narrow: ['viewport'] })).toBe('var(--narrow)');
  expect(at(wide, ['.a'], 'color', { narrow: ['*'] })).toBe('var(--narrow)');
  // A container: only with that container narrow.
  const contained = `${base} @container seo-panel (width < 298px) { .a { color: var(--tight); } }`;
  expect(at(contained, ['.a'], 'color')).toBe('var(--base)');
  expect(at(contained, ['.a'], 'color', { narrow: ['chrome', 'viewport'] })).toBe('var(--base)');
  expect(at(contained, ['.a'], 'color', { narrow: ['seo-panel'] })).toBe('var(--tight)');
  expect(at(contained, ['.a'], 'color', { narrow: ['*'] })).toBe('var(--tight)');
  expect(at(`${base} @container gsc (max-width: 324px) { .a { color: var(--tight); } }`, ['.a'], 'color', { narrow: ['gsc'] })).toBe('var(--tight)');
  // A container's height: its own state, not its width's.
  const shortOne = `${base} @container devtools (height < 200px) { .a { color: var(--short); } }`;
  expect(at(shortOne, ['.a'], 'color')).toBe('var(--base)');
  expect(at(shortOne, ['.a'], 'color', { narrow: ['devtools'] })).toBe('var(--base)');
  expect(at(shortOne, ['.a'], 'color', { narrow: ['devtools:short'] })).toBe('var(--short)');
  expect(at(shortOne, ['.a'], 'color', { narrow: ['*'] })).toBe('var(--short)');
  // Feature queries: a positive one always, `not` never.
  expect(at(`${base} @supports (display: grid) { .a { color: var(--grid); } }`, ['.a'], 'color')).toBe('var(--grid)');
  expect(at(`${base} @supports not (display: grid) { .a { color: var(--old); } }`, ['.a'], 'color')).toBe('var(--base)');
  // Keyframes are never an element's rule.
  expect(at(`${base} @keyframes k { from { color: var(--frame); } }`, ['.a'], 'color')).toBe('var(--base)');
  // `and`, and an at-rule inside another: all must hold.
  const both = `${base} @media (forced-colors: active) and (prefers-reduced-motion: reduce) { .a { color: GrayText; } }`;
  expect(at(both, ['.a'], 'color', { forced: true })).toBe('var(--base)');
  expect(at(both, ['.a'], 'color', { forced: true, reducedMotion: true })).toBe('GrayText');
  const inside = `${base} @media (forced-colors: active) { @container chrome (width < 748px) { .a { color: Canvas; } } }`;
  expect(at(inside, ['.a'], 'color', { forced: true })).toBe('var(--base)');
  expect(at(inside, ['.a'], 'color', { narrow: ['chrome'] })).toBe('var(--base)');
  expect(at(inside, ['.a'], 'color', { forced: true, narrow: ['chrome'] })).toBe('Canvas');
  expect(at(`${base} @media screen and (prefers-color-scheme: dark) { .a { color: var(--night); } }`, ['.a'], 'color', {}, 'dark')).toBe('var(--night)');
  // Native nesting under one parent selector: each `&` replaced by it, a descendant without it, an at-rule nested in a rule.
  const nested = `.a { color: var(--base); &:hover { color: var(--hover); } &[x] { color: var(--x); } .c { color: var(--child); } & + & { color: var(--next); } @media (forced-colors: active) { color: GrayText; } }`;
  expect(at(nested, ['.a', '.a:hover'], 'color')).toBe('var(--hover)');
  expect(at(nested, ['.a', '.a[x]'], 'color')).toBe('var(--x)');
  expect(at(nested, ['.a .c'], 'color')).toBe('var(--child)');
  expect(at(nested, ['.a + .a'], 'color')).toBe('var(--next)');
  expect(at(nested, ['.a'], 'color')).toBe('var(--base)');
  expect(at(nested, ['.a'], 'color', { forced: true })).toBe('GrayText');
  // ... at the parent's specificity and its own: `.a.b:hover` beats a later `.a:hover`, as in Chromium.
  expect(at('.a.b { &:hover { color: var(--nested); } } .a:hover { color: var(--later); }', ['.a.b:hover', '.a:hover'], 'color')).toBe('var(--nested)');
  // A positive feature query and a leading `not`, each over one declaration.
  expect(at(`${base} @supports (color: rgb(0 0 0)) { .a { color: var(--fn); } }`, ['.a'], 'color')).toBe('var(--fn)');
  // What it can't apply, it refuses: nothing is skipped unread.
  const refused = {
    '@layer': `${base} @layer x { .a { color: var(--l); } }`,
    'a lower-bound width': `${base} @media (min-width: 600px) { .a { color: var(--l); } }`,
    'a lower-bound container width': `${base} @container chrome (width > 748px) { .a { color: var(--l); } }`,
    'a lower-bound container height': `${base} @container devtools (height > 200px) { .a { color: var(--l); } }`,
    'a comma list': `${base} @media print, (max-width: 600px) { .a { color: var(--l); } }`,
    'not in a media query': `${base} @media not (forced-colors: active) { .a { color: var(--l); } }`,
    'or in a media query': `${base} @media (forced-colors: active) or (prefers-reduced-motion: reduce) { .a { color: var(--l); } }`,
    'an unknown media feature': `${base} @media (hover: hover) { .a { color: var(--l); } }`,
    'an unnamed container': `${base} @container (max-width: 300px) { .a { color: var(--l); } }`,
    'a container named by a keyword': `${base} @container not (width < 300px) { .a { color: var(--l); } }`,
    'a not inside a feature query': `${base} @supports (not (display: grid)) { .a { color: var(--l); } }`,
    'a not joined in a feature query': `${base} @supports (display: grid) and (not (display: flex)) { .a { color: var(--l); } }`,
    'a selector() feature query': `${base} @supports selector(:has(a)) { .a { color: var(--l); } }`,
    // Nesting under a selector list takes :is() of the whole list (its highest specificity, an & matching any member): not modelled.
    'nesting under a list (Sol)': '.a, .b.c { &:hover { color: red; } } .a:hover { color: green; }',
    'nesting under a list (Opus)': '.k:hover { color: blue; } div, .a { &:hover { color: red; } }',
    'a repeated & under a list': '.a, .b { & + & { color: red; } }',
    'a descendant under a list': '.a, .b { .c { color: red; } }',
    'an at-rule under a list': '.a, .b { @media (forced-colors: active) { color: GrayText; } }',
    'an & inside a string': `.a { &[title='&'] { color: red; } }`,
  };
  for (const [label, css] of Object.entries(refused)) expect.soft(() => at(css, ['.a'], 'color'), label).toThrow("can't apply");
  // A guarded property a width or motion rule undoes now fails in that state.
  const ring = '.t:focus-visible { box-shadow: var(--focus-ring); outline: 2px solid transparent; } @container chrome (width < 748px) { .t:focus-visible { box-shadow: none; } }';
  expect(at(ring, ['.t:focus-visible'], 'box-shadow')).toBe('var(--focus-ring)');
  expect(at(ring, ['.t:focus-visible'], 'box-shadow', CASCADE_CONTEXTS[2])).toBe('none');
  // Every renderer stylesheet's at-rules are ones it applies, in every state.
  for (const name of STYLESHEETS) {
    for (const context of CASCADE_CONTEXTS) {
      for (const theme of THEME_NAMES) {
        for (const forced of [false, true]) expect(() => cascadeBlocksApply(read(name), theme, { ...context, forced }), `${name} (${context.name}, ${theme})`).not.toThrow();
      }
    }
  }
});

test('text-colour-rules-resolve', () => {
  // The resolver itself: specificity, then source order; a component property followed.
  const sample = `.a { color: var(--x); --t: var(--one); } .a[data-k='v'] { --t: var(--two); } .a { color: var(--t); }
    @media (prefers-color-scheme: dark) { .a { color: var(--three); } }`;
  expect(resolveOnElement(sample, ['.a'], 'color', 'light')).toBe('var(--one)');
  expect(resolveOnElement(sample, ['.a', ".a[data-k='v']"], 'color', 'light')).toBe('var(--two)');
  expect(resolveOnElement(sample, ['.a'], 'color', 'dark')).toBe('var(--three)');
  expect(specificity('.update-button.update-primary:hover:not(:disabled)')).toBe(4000);
  // A cascade of two stylesheets (`loadsBefore`): the later one's rule wins a tie, so a feature sheet's
  // one-class rule loses to a shared control's in styles.css, and two classes win whatever the order.
  const feature = '.x-danger { color: var(--danger-ink); } .b.x-danger { color: var(--danger-ink); }';
  const shared = '.b { color: var(--text); }';
  expect(resolveOnElement(`${feature}\n${shared}`, ['.b', '.x-danger'], 'color', 'light')).toBe('var(--text)');
  expect(resolveOnElement(`${feature}\n${shared}`, ['.b', '.x-danger', '.b.x-danger'], 'color', 'light')).toBe('var(--danger-ink)');

  const pairs: readonly { fg: string; bg: string }[] = CONTRAST_PAIRS;
  const rules: readonly TextColourRule[] = TEXT_COLOUR_RULES;
  for (const rule of rules) {
    for (const { theme, context, state } of STATES) {
      const css = cascade(rule);
      expect(resolveOnElement(css, rule.element, 'color', theme, context), `${rule.element.at(-1)} (${state})`).toBe(`var(${rule.color})`);
      if (rule.background !== undefined) {
        expect(resolveOnElement(css, rule.element, 'background', theme, context), `${rule.element.at(-1)} background (${state})`).toBe(`var(${rule.background})`);
      }
      // A disabled button shown by its colours is never faded as well (or instead).
      if (rule.unfaded) {
        // Only "no opacity" is swallowed, as the focus-ring check does.
        const faded = (() => {
          try {
            return resolveOnElement(css, rule.element, 'opacity', theme, context);
          } catch (error) {
            if (error instanceof Error && error.message.endsWith(`: no opacity (${theme})`)) return '1';
            throw error;
          }
        })();
        expect(faded, `${rule.element.at(-1)}: opacity (${state})`).toBe('1');
      }
      // The declarations the colour only works with (an SVG stroke drawn in currentColor).
      for (const [property, value] of Object.entries(rule.drawn ?? {})) {
        expect(resolveOnElement(css, rule.element, property, theme, context), `${rule.element.at(-1)} ${property} (${state})`).toBe(value);
      }
    }
    expect(
      pairs.some((pair) => pair.fg === rule.color && (rule.background === undefined || pair.bg === rule.background)),
      `${rule.color}${rule.background ? ` on ${rule.background}` : ''} has a CONTRAST_PAIRS entry`,
    ).toBe(true);
  }
});

/** Every selector of `css`'s rules, each normalized (whitespace collapsed), its list split. */
const selectorsOf = (css: string) => new Set(parse(css).blocks.flatMap((block) => splitSelectors(block.at(-1) ?? '').map((s) => s.replace(/\s+/g, ' ').trim())));

/** What `property` resolves to on `element` in `css`, or `null` when no rule sets it. */
function resolvedOrNull(css: string, element: readonly string[], property: string, theme: 'light' | 'dark', options: ResolveOptions = {}): string | null {
  try {
    return resolveOnElement(css, element, property, theme, options);
  } catch (error) {
    if (error instanceof Error && error.message.endsWith(`: no ${property} (${theme})`)) return null;
    throw error;
  }
}

/** A selector's subject: its last compound (after its last combinator outside parentheses). */
function subjectCompound(selector: string): string {
  let depth = 0;
  let start = 0;
  const text = selector.trim();
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (depth === 0 && /[\s>+~]/.test(ch)) start = i + 1;
  }
  return text.slice(start);
}

/**
 * Whether a selector can match the document's root or body itself: its subject is `:root`, `html`, `body` or
 * the universal selector (which matches the body too), each with any classes, attributes or pseudo-classes
 * after it, or a `:where()` or `:is()` holding one; never a pseudo-element.
 */
function setsRootOrBody(selector: string): boolean {
  const subject = subjectCompound(selector);
  if (subject.includes('::')) return false;
  const wrapped = /^:(?:where|is)\((.*)\)/.exec(subject);
  if (wrapped) return splitSelectors(wrapped[1]!).some(setsRootOrBody);
  return /^(?:\*|:root|html|body)(?![\w-])/.test(subject);
}

/** The declarations of `css` that set a font (shorthand or longhand) on a selector that can match the root or body. */
const rootFontDeclarations = (css: string) =>
  parse(css)
    .declarations.filter((d) => (d.property === 'font' || FONT_LONGHANDS.includes(d.property)) && splitSelectors(d.context.at(-1) ?? '').some(setsRootOrBody))
    .map((d) => `${d.context.join(' > ')} { ${d.property}: ${d.value} }`);

test('body-sets-the-base-type', () => {
  // The matcher: the root and body by name, inside `:where()` or `:is()`, and the universal selector (which sets
  // the body's own font too); not a descendant of them, a class, or a pseudo-element.
  const caught: Record<string, string> = {
    ':where(body) font': ':where(body) { font: var(--text-small); }',
    ':where(body) line-height': ':where(body) { line-height: 2; }',
    'the universal selector': '* { font-size: 15px; }',
    ':is(html) font-weight': ':is(html) { font-weight: 600; }',
    'body in a list': '.x, body { font-style: italic; }',
  };
  for (const [label, css] of Object.entries(caught)) expect.soft(rootFontDeclarations(css), label).not.toEqual([]);
  const passed: Record<string, string> = {
    'a descendant of body': 'body .x { font: var(--text-small); }',
    'a class named body': '.body { font: var(--text-small); }',
    'a pseudo-element of everything': '*::before { font-size: 15px; }',
    'a descendant of everything': '* .x { font-weight: 600; }',
    'no font': ':where(body) { color: red; }',
  };
  for (const [label, css] of Object.entries(passed)) expect.soft(rootFontDeclarations(css), label).toEqual([]);

  const typeTokens = new Set<string>(SIGNAL_TOKENS.type.map((token) => token.name));
  expect(typeTokens.has(BASE_TYPE.font), BASE_TYPE.font).toBe(true);
  for (const file of BASE_TYPE.stylesheets) {
    const css = read(file);
    // The body's font is exactly the token, and nothing beside it reshapes the type.
    const body = parse(css).declarations.filter((d) => d.context.length === 1 && splitSelectors(d.context[0]!).some((s) => s.trim() === BASE_TYPE.selector));
    const type = body.filter((d) => d.property === 'font' || FONT_LONGHANDS.includes(d.property) || d.property === 'letter-spacing');
    expect(type.map((d) => `${d.property}: ${d.value}`), file).toEqual([`font: var(${BASE_TYPE.font})`]);
    // Buttons and fields take the font around them (Chromium's own stylesheet would give them a system font).
    const inherit = parse(css).declarations.filter((d) => d.context.length === 1 && d.property === 'font' && d.value === 'inherit');
    const inheriting = new Set(inherit.flatMap((d) => splitSelectors(d.context[0]!).map((s) => s.trim())));
    for (const element of BASE_TYPE.inherit) expect(inheriting.has(element), `${file}: ${element} { font: inherit }`).toBe(true);
  }
  // No other rule of any renderer stylesheet sets a font on the document's root or body.
  const others = STYLESHEETS.flatMap((file) => rootFontDeclarations(read(file)).map((d) => `${file}: ${d}`));
  expect(others.sort()).toEqual(BASE_TYPE.stylesheets.map((file) => `${file}: ${BASE_TYPE.selector} { font: var(${BASE_TYPE.font}) }`).sort());
  // A font set anywhere names a type token (or inherits): no stylesheet spells out a face, the system stack included.
  const spelled = STYLESHEETS.filter((file) => file !== FONTS_STYLESHEET).flatMap((file) =>
    parse(read(file))
      .declarations.filter((d) => (d.property === 'font' && !/^var\(--text-[a-z]+\)$|^inherit$/.test(d.value)) || d.property === 'font-family')
      .map((d) => `${file}: ${d.context.join(' > ')} { ${d.property}: ${d.value} }`),
  );
  expect(spelled).toEqual([]);
});

test('text-type-rules-resolve', () => {
  // The resolver: a `font` shorthand resets a weight or style set before it, a later longhand sets it again,
  // and a panel's own rule naming both classes wins over the shared button's, whatever the order.
  const sample = `.b { font: var(--text-small); font-weight: 600; font-style: italic; } .b { font: var(--text-body); } .c { font-weight: 500; }`;
  expect(resolveOnElement(sample, ['.b'], 'font', 'light')).toBe('var(--text-body)');
  expect(resolvedOrNull(sample, ['.b'], 'font-weight', 'light')).toBeNull();
  expect(resolvedOrNull(sample, ['.b'], 'font-style', 'light')).toBeNull();
  expect(resolveOnElement(sample, ['.b', '.c'], 'font-weight', 'light')).toBe('500');
  const feature = '.panel-button.x { font: var(--text-small); }';
  const shared = '.panel-button { font: var(--text-body); font-weight: 500; }';
  expect(resolveOnElement(`${feature}\n${shared}`, ['.panel-button', '.panel-button.x'], 'font', 'light')).toBe('var(--text-small)');
  expect(resolvedOrNull(`${feature}\n${shared}`, ['.panel-button', '.panel-button.x'], 'font-weight', 'light')).toBeNull();

  const typeTokens = new Set<string>(SIGNAL_TOKENS.type.map((token) => token.name));
  const familyOf = (token: string) => (SIGNAL_TOKENS.type.find((t) => t.name === token)!.light.includes('Geist Mono') ? 'Geist Mono' : 'Geist');
  const rules: readonly TextTypeRule[] = TEXT_TYPE_RULES;
  for (const rule of rules) {
    const css = cascade(rule);
    const label = rule.element.at(-1)!;
    expect(typeTokens.has(rule.font), `${label}: ${rule.font} is a type token`).toBe(true);
    if (rule.weight !== undefined)
      expect(BUNDLED_FONTS.some((font) => font.family === familyOf(rule.font) && String(font.weight) === rule.weight), `${label}: ${familyOf(rule.font)} ${rule.weight} is bundled`).toBe(true);
    const selectors = selectorsOf(css);
    for (const selector of rule.element) expect(selectors.has(selector), `${rule.stylesheet} has ${selector}`).toBe(true);
    for (const { theme, context, state } of STATES) {
      expect(resolveOnElement(css, rule.element, 'font', theme, context), `${label}: font (${state})`).toBe(`var(${rule.font})`);
      expect(resolvedOrNull(css, rule.element, 'font-weight', theme, context), `${label}: font-weight (${state})`).toBe(rule.weight ?? null);
      expect(resolvedOrNull(css, rule.element, 'font-style', theme, context), `${label}: font-style (${state})`).toBe(rule.style ?? null);
      if (rule.display !== undefined) expect(resolvedOrNull(css, rule.element, 'display', theme, context), `${label}: display (${state})`).toBe(rule.display);
    }
  }
  // The six texts the visual baseline drew in the system stack are each covered.
  const covered = rules.map((rule) => rule.why).join(' ');
  for (const text of ['Run accessibility check', 'Fetch again', 'Check for selector updates', 'Enable on-device intent', 'Classify', 'Not set']) expect(covered, text).toContain(`"${text}"`);
});

test('focus-rings-outlast-hover-and-busy', () => {
  // The resolver: `:where()` adds nothing, and a comma inside it does not split the list.
  expect(specificity(".a:hover:where(:not([x], :disabled))")).toBe(2000);
  const sample = `.a:hover:where(:not([x], :disabled)), .b { box-shadow: none; } .a:focus-visible { box-shadow: var(--ring); }`;
  expect(resolveOnElement(sample, ['.a:hover:where(:not([x], :disabled))', '.a:focus-visible'], 'box-shadow', 'light')).toBe('var(--ring)');

  const rules: readonly FocusRingRule[] = FOCUS_RING_RULES;
  expect(rules.length).toBeGreaterThan(0);
  // The ring, alone or after inset layers (a pressed tile's inner line): never after or before an outer layer.
  expect(isFocusRing('var(--focus-ring)')).toBe(true);
  expect(isFocusRing('inset 0 0 0 1px var(--accent), var(--focus-ring)')).toBe(true);
  expect(isFocusRing('0 0 0 1px var(--accent), var(--focus-ring)'), 'an outer layer before it').toBe(false);
  expect(isFocusRing('var(--focus-ring), inset 0 0 0 1px var(--accent)'), 'a layer after it').toBe(false);
  expect(isFocusRing('inset 0 0 0 1px var(--accent)'), 'no ring').toBe(false);
  for (const rule of rules) {
    const css = cascade(rule);
    // Every selector named is one of the stylesheet's (a typo would quietly drop out of the cascade).
    const selectors = new Set(parse(css).blocks.flatMap((block) => splitSelectors(block.at(-1) ?? '').map((s) => s.replace(/\s+/g, ' ').trim())));
    for (const selector of rule.element) expect(selectors.has(selector), `${rule.stylesheet} has ${selector}`).toBe(true);
    for (const { theme, context, state } of STATES) {
      const shadow = resolveOnElement(css, rule.element, 'box-shadow', theme, context);
      expect(isFocusRing(shadow), `${rule.why}: box-shadow ${shadow} (${state})`).toBe(true);
      // ... and an entry that keeps an inner line has it, exactly, before the ring.
      if (rule.insetBefore !== undefined) expect(shadow, `${rule.why}: its inset line (${state})`).toBe(`${rule.insetBefore}, var(--focus-ring)`);
      expect(resolveOnElement(css, rule.element, 'outline', theme, context), `${rule.why}: outline (${state})`).toBe('2px solid transparent');
      // Nothing fades the ring: an opacity, if the element's rules set one, is 1 (only "no opacity" is swallowed).
      const faded = (() => {
        try {
          return resolveOnElement(css, rule.element, 'opacity', theme, context);
        } catch (error) {
          if (error instanceof Error && error.message.endsWith(`: no opacity (${theme})`)) return '1';
          throw error;
        }
      })();
      expect(faded, `${rule.why}: opacity (${state})`).toBe('1');
    }
  }
});

/** A focused control's box-shadow: `var(--focus-ring)`, alone or after inset layers only. */
function isFocusRing(shadow: string): boolean {
  const layers = splitSelectors(shadow).map((layer) => layer.trim());
  return layers.at(-1) === 'var(--focus-ring)' && layers.slice(0, -1).every((layer) => /^inset\s/.test(layer));
}

test('fades-spare-focus', () => {
  /** Every selector of a rule that fades (opacity under 1) in `css` that does not end in :not(:focus-within). */
  const problemsIn = (css: string) => {
    const fades = parse(css).declarations.filter((d) => d.property === 'opacity' && Number.parseFloat(d.value) < 1);
    const bare = fades.flatMap((d) => splitSelectors(d.context.at(-1) ?? '').map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => !s.endsWith(':not(:focus-within)')));
    return { fades: fades.length, bare };
  };
  expect(problemsIn(".r[data-pending='true'] .d:not(:focus-within) { opacity: 0.55; }")).toEqual({ fades: 1, bare: [] });
  expect(problemsIn(".r[data-pending='true'] .d { opacity: 0.55; }").bare, 'the same fade without it').toHaveLength(1);
  expect(problemsIn('.a:not(:focus-within), .b { opacity: 0.5; }').bare, 'a list with one selector that lacks it').toEqual(['.b']);
  expect(problemsIn('.a { opacity: 1; }').fades, 'full strength is no fade').toBe(0);
  for (const entry of FADES_SPARE_FOCUS) {
    const { fades, bare } = problemsIn(read(entry.stylesheet));
    expect(fades, `${entry.stylesheet} has a fade (${entry.why})`).toBeGreaterThan(0);
    expect(bare, entry.why).toEqual([]);
  }
});

test('busy-buttons-show-under-forced-colours', () => {
  // The resolver's forced mode: the forced-colours block joins the cascade, at its specificity and place;
  // a `border` shorthand counts as its colour.
  const sample = `.b { border: 1px solid transparent; color: var(--x); } @media (forced-colors: active) { .b[x] { color: GrayText; } } .b.p[x] { color: var(--y); }`;
  expect(resolveOnElement(sample, ['.b', '.b[x]'], 'color', 'light', { forced: true })).toBe('GrayText');
  expect(resolveOnElement(sample, ['.b', '.b[x]'], 'color', 'light')).toBe('var(--x)');
  expect(resolveOnElement(sample, ['.b', '.b[x]', '.b.p[x]'], 'color', 'light', { forced: true })).toBe('var(--y)');
  expect(resolveOnElement(sample, ['.b'], 'border-color', 'dark', { forced: true })).toBe('transparent');

  const entries: readonly ForcedColoursBusy[] = FORCED_COLOURS_BUSY;
  for (const entry of entries) {
    const css = cascade(entry);
    const selectors = new Set(parse(css).blocks.flatMap((block) => splitSelectors(block.at(-1) ?? '').map((s) => s.replace(/\s+/g, ' ').trim())));
    for (const selector of entry.element) expect(selectors.has(selector), `${entry.stylesheet} has ${selector}`).toBe(true);
    for (const { theme, context, state } of STATES) {
      for (const property of ['color', 'border-color']) {
        expect(resolveOnElement(css, entry.element, property, theme, { ...context, forced: true }).toLowerCase(), `${entry.why}: ${property} under forced colours (${state})`).toBe('graytext');
      }
    }
  }
});

test('pressed-toggles-show-under-forced-colours', () => {
  const entries: readonly ForcedColoursPressed[] = FORCED_COLOURS_PRESSED;
  for (const entry of entries) {
    const css = cascade(entry);
    const selectors = new Set(parse(css).blocks.flatMap((block) => splitSelectors(block.at(-1) ?? '').map((s) => s.replace(/\s+/g, ' ').trim())));
    for (const selector of entry.element) expect(selectors.has(selector), `${entry.stylesheet} has ${selector}`).toBe(true);
    for (const { theme, context, state } of STATES) {
      const edge = (element: readonly string[]) => resolveOnElement(css, element, 'border-color', theme, { ...context, forced: true }).toLowerCase();
      expect(edge(entry.element), `${entry.why}: border-color under forced colours (${state})`).toBe('highlight');
      // The unchosen item resets the transparent border forced colours would paint, so only the chosen one draws an edge.
      if (entry.rest !== undefined) expect(edge(entry.element.slice(0, 1)), `${entry.why}: the unchosen item's edge under forced colours (${state})`).toBe(entry.rest);
      if (entry.match !== undefined) expect(edge(entry.element.slice(0, 2)), `${entry.why}: a match's edge under forced colours (${state})`).toBe(entry.match);
    }
  }
  // At least the four the Changes panel's PR added keep their unchosen items at the canvas.
  expect(entries.filter((entry) => entry.rest === 'canvas').length).toBeGreaterThanOrEqual(4);
});

test('status-marks-keep-their-colours-under-forced-colours', () => {
  // The resolver's forced mode reads the forced-colours block for any property.
  const sample = `.d { background: var(--x); } @media (forced-colors: active) { .d { forced-color-adjust: none; } }`;
  expect(resolveOnElement(sample, ['.d'], 'forced-color-adjust', 'light', { forced: true })).toBe('none');
  expect(() => resolveOnElement(sample, ['.d'], 'forced-color-adjust', 'light')).toThrow('no forced-color-adjust');

  const entries: readonly ForcedColoursBusy[] = FORCED_COLOURS_KEPT;
  expect(entries.length).toBeGreaterThan(0);
  for (const entry of entries) {
    const css = cascade(entry);
    const selectors = new Set(parse(css).blocks.flatMap((block) => splitSelectors(block.at(-1) ?? '').map((s) => s.replace(/\s+/g, ' ').trim())));
    for (const selector of entry.element) expect(selectors.has(selector), `${entry.stylesheet} has ${selector}`).toBe(true);
    for (const { theme, context, state } of STATES) {
      expect(resolveOnElement(css, entry.element, 'forced-color-adjust', theme, { ...context, forced: true }), `${entry.why}: forced-color-adjust (${state})`).toBe('none');
    }
  }
});

// specs/desktop-performance.feature.md (shared-table-check)
test('shared-table-check', () => {
  const glyph = read('pass-check.svg');
  expect(glyph).toContain(`viewBox="${PASS_CHECK.viewBox}"`);
  expect(glyph).toContain(`d="${PASS_CHECK.d}"`);
  expect(glyph).toContain(`stroke-width="${PASS_CHECK.strokeWidth}"`);
  expect(glyph).toContain('fill="none"');
  expect(glyph).toContain('stroke-linecap="round"');
  expect(glyph).toContain('stroke-linejoin="round"');
});

test('pass-marks-draw-a-check', () => {
  // The glyph's markup is checked where it renders (overview-page-type.test.ts, seo-sidebar.e2e.ts). It is
  // sized and stroked by styles.css: --ok by `stroke` (forced colours leave it, and it is no text colour),
  // 2px, which a 1× screen draws solid at this size.
  const css = read('styles.css');
  const drawn = { width: PASS_CHECK.size, height: PASS_CHECK.size, fill: 'none', stroke: 'var(--ok)', 'stroke-width': PASS_CHECK.strokeWidth };
  // In every cascade state (CASCADE_CONTEXTS: default, reduced motion, the narrowest panel), light and dark.
  for (const { theme, context, state } of STATES) {
    for (const [property, value] of Object.entries(drawn)) expect(resolveOnElement(css, [PASS_CHECK.selector], property, theme, context), `${property} (${state})`).toBe(value);
  }
  // What it sits on: never a green disc (the check would vanish), in light, dark and forced colours.
  for (const back of PASS_CHECK.backs) {
    for (const { theme, context, state } of STATES) {
      expect(resolveOnElement(read(back.stylesheet), back.element, 'background', theme, context), `${back.why}: background (${state})`).toBe(back.background);
      expect(resolveOnElement(read(back.stylesheet), back.element, 'background', theme, { ...context, forced: true }), `${back.why}: background under forced colours (${state})`).toBe(back.forced);
    }
  }
  // --ok on what it sits on: the rail's halo (the sheet; a selected item's or the menu's card) and Overview's card.
  const pairs: readonly ContrastPair[] = CONTRAST_PAIRS;
  for (const bg of ['--bg-sheet', '--bg-surface']) expect(pairs.some((p) => p.fg === '--ok' && p.bg === bg && p.over === undefined && p.min >= 3), `--ok on ${bg}`).toBe(true);
});

test('only-kept-marks-opt-out-of-forced-colours', () => {
  const check = (css: string, stylesheet: string) => forcedAdjustProblems(parse(css).declarations, stylesheet, stylesheet);
  // The kept marks, at the top level or inside a forced-colours block, either way round.
  expect(check('.seo-rail-dot { forced-color-adjust: none; }', 'styles.css')).toEqual([]);
  expect(check('@media (forced-colors: active) { .status-mark { forced-color-adjust: none; } }', 'surfaces.css')).toEqual([]);
  expect(check('.seo-rail-dot { @media (forced-colors: active) { forced-color-adjust: none; } }', 'styles.css')).toEqual([]);
  // Anything else, in any stylesheet and any rule (a surface's or not), with any value.
  const caught: Record<string, [string, string]> = {
    'an unconverted panel in styles.css': ['.seo-speed-source { forced-color-adjust: none; }', 'styles.css'],
    'a kept selector in another stylesheet': ['.seo-rail-dot { forced-color-adjust: none; }', 'settings.css'],
    'an Overview class in settings.css': ['.seo-overview { forced-color-adjust: none; }', 'settings.css'],
    'auto (handing back is not supported yet)': ['.seo-speed-source { forced-color-adjust: auto; }', 'styles.css'],
    'a list with one unkept selector': ['.seo-rail-dot, .seo-speed-source { forced-color-adjust: none; }', 'styles.css'],
    'nested in an at-rule, unkept': ['.seo-speed-source { @media (forced-colors: active) { forced-color-adjust: none; } }', 'styles.css'],
    'a kept mark handed back in a nested block': ['.status-mark { @media (forced-colors: active) { forced-color-adjust: auto; } }', 'surfaces.css'],
  };
  for (const [name, [css, stylesheet]] of Object.entries(caught)) expect(check(css, stylesheet), name).not.toEqual([]);
  // Every renderer stylesheet, whole.
  for (const name of STYLESHEETS) expect(check(read(name), name), name).toEqual([]);
});

/** A selector's compounds: split at the combinators (space, >, +, ~) outside parentheses and brackets. */
function compounds(selector: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of selector) {
    if (ch === '(' || ch === '[') depth += 1;
    else if (ch === ')' || ch === ']') depth -= 1;
    if (depth === 0 && /[\s>+~]/.test(ch)) {
      if (current !== '') parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  return current === '' ? parts : [...parts, current];
}

/** Whether `compound` names the class `name` (with its dot) outside its parentheses, on a class boundary. */
function classIn(compound: string, name: string): boolean {
  let top = '';
  let depth = 0;
  for (const ch of compound) {
    if (ch === '(') depth += 1;
    if (depth === 0) top += ch;
    if (ch === ')') depth -= 1;
  }
  return new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(top);
}

test('hover-overlays-skip-pressed-controls', () => {
  // A hover rule of `control` that lays a fill must exclude [aria-pressed='true'] in its own :not(…).
  const problemsIn = (css: string, control: string) => {
    const problems: string[] = [];
    let rules = 0;
    for (const d of parse(css).declarations) {
      if (d.property !== 'box-shadow' && !d.property.startsWith('background')) continue;
      for (const selector of splitSelectors(d.context.at(-1) ?? '').map((s) => s.replace(/\s+/g, ' ').trim())) {
        // Every compound (between combinators) holding the class, on a class boundary, and :hover.
        for (const compound of compounds(selector)) {
          if (!classIn(compound, control) || !/:hover(?![\w-])/.test(compound)) continue;
          rules += 1;
          const excluded = /:not\([^)]*\[aria-pressed='true'\]/.test(compound);
          if (!excluded) problems.push(`${selector} { ${d.property} } also lays its hover over a pressed ${control}`);
        }
      }
    }
    return { problems, rules };
  };
  expect(problemsIn(".x:hover:where(:not(:disabled, [aria-pressed='true'])) { box-shadow: var(--a); }", '.x')).toEqual({ problems: [], rules: 1 });
  expect(problemsIn('.x:hover:where(:not(:disabled)) { box-shadow: var(--a); }', '.x').problems).toHaveLength(1);
  expect(problemsIn('.x:hover { background: var(--a); }', '.x').problems).toHaveLength(1);
  expect(problemsIn('.x:hover { color: var(--a); }', '.x').rules).toBe(0);
  // Any compound holding the class and :hover, in any order, after any ancestor (council round 2).
  expect(problemsIn('.x.y:hover { box-shadow: var(--a); }', '.x').problems, 'a compound with another class').toHaveLength(1);
  expect(problemsIn('.x:not(:disabled):hover { box-shadow: var(--a); }', '.x').problems, ':hover after a :not()').toHaveLength(1);
  expect(problemsIn('.tools .x:hover { background: var(--a); }', '.x').problems, 'after an ancestor').toHaveLength(1);
  expect(problemsIn(".tools .x:not(:disabled, [aria-pressed='true']):hover { background: var(--a); }", '.x')).toEqual({ problems: [], rules: 1 });
  expect(problemsIn('.x-danger:hover { box-shadow: var(--a); }', '.x').rules, 'another class with the same stem').toBe(0);
  expect(problemsIn(".x:hover .y:not([aria-pressed='true']) { box-shadow: var(--a); }", '.x').problems, 'the exclusion on another compound').toHaveLength(1);

  const entries: readonly HoverSkipsPressed[] = HOVER_OVERLAYS_SKIP_PRESSED;
  for (const entry of entries) {
    const { problems, rules } = problemsIn(read(entry.stylesheet), entry.control);
    expect(rules, `${entry.stylesheet} has a hover rule for ${entry.control}`).toBeGreaterThan(0);
    expect(problems, entry.why).toEqual([]);
  }
});

/** What keeps `element`'s pressed edge in `css` from being `var(<edge>)` drawn on a visible border. */
function edgeProblems(css: string, element: readonly string[], edge: string): string[] {
  const problems: string[] = [];
  for (const { theme, context, state } of STATES) {
    const colour = resolveOnElement(css, element, 'border-color', theme, context);
    if (colour !== `var(${edge})`) problems.push(`border-color ${colour} (${state})`);
    // ... on a border that draws: a non-zero width and a visible style (the shorthand counts).
    const width = resolveOnElement(css, element, 'border-width', theme, context);
    if (!(Number.parseFloat(width) > 0)) problems.push(`border-width ${width} (${state})`);
    const style = resolveOnElement(css, element, 'border-style', theme, context);
    if (style === 'none' || style === 'hidden') problems.push(`border-style ${style} (${state})`);
  }
  return problems;
}

/** The `@keyframes` names of `css` whose frames set `opacity` (a pulse), built once per stylesheet text. */
const FADING_KEYFRAMES = new Map<string, Set<string>>();
function fadingKeyframes(css: string): Set<string> {
  let names = FADING_KEYFRAMES.get(css);
  if (names === undefined) {
    names = new Set(
      parse(css)
        .declarations.filter((d) => d.property === 'opacity')
        .flatMap((d) => d.context.map((level) => /^@keyframes\s+([\w-]+)$/.exec(level)?.[1]).filter((name): name is string => name !== undefined)),
    );
    FADING_KEYFRAMES.set(css, names);
  }
  return names;
}

/** The rules of `css` that run a fading animation on an element whose subject compound names one of `classes`. */
function fadingAnimations(css: string, classes: readonly string[]): string[] {
  const fading = fadingKeyframes(css);
  if (fading.size === 0) return [];
  const named = classes.map((name) => new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`));
  return parse(css)
    .declarations.filter((d) => (d.property === 'animation' || d.property === 'animation-name') && d.value.split(/[\s,]+/).some((word) => fading.has(word)))
    .filter((d) => !(d.context.at(-1) ?? '').startsWith('@') && splitSelectors(d.context.at(-1) ?? '').some((selector) => named.some((name) => name.test(subjectCompound(selector)))))
    .map((d) => `${d.context.at(-1)} { ${d.property}: ${d.value} }`);
}

/** What keeps a `DISABLED_CONTROLS` entry's element in `css` from showing disabled by its colour alone. */
function disabledProblems(css: string, entry: DisabledControl): string[] {
  const problems: string[] = [];
  const selectors = new Set(parse(css).blocks.flatMap((block) => splitSelectors(block.at(-1) ?? '').map((s) => s.replace(/\s+/g, ' ').trim())));
  for (const selector of entry.element) if (!selectors.has(selector)) problems.push(`no ${selector}`);
  if (problems.length > 0) return problems;
  // ... nor pulsed: an animation of opacity on any rule naming its classes (on the subject) is a fade too.
  const classes = [...new Set(entry.element.flatMap((selector) => subjectCompound(selector).match(/\.[\w-]+/g) ?? []))];
  for (const rule of fadingAnimations(css, classes)) problems.push(`pulses: ${rule}`);
  for (const { theme, context, state } of STATES) {
    const colour = resolveOnElement(css, entry.element, 'color', theme, context);
    if (colour !== DISABLED_INK) problems.push(`color ${colour} (${state})`);
    // ... by its colour alone, never faded as well (only "no opacity" is swallowed, as the focus-ring check does).
    try {
      const opacity = resolveOnElement(css, entry.element, 'opacity', theme, context);
      if (opacity !== '1') problems.push(`opacity ${opacity} (${state})`);
    } catch (error) {
      if (!(error instanceof Error && error.message.endsWith(`: no opacity (${theme})`))) throw error;
    }
  }
  return problems;
}

// specs/design-tokens.feature.md — primary-button-colours-change-together
test('primary-button-colours-change-together', () => {
  const css = read('styles.css');
  for (const [button, primary] of [['.panel-button', '.panel-button-primary'], ['.update-button', '.update-primary']] as const) {
    for (const target of ['', ':disabled', "[aria-disabled='true']"]) {
      const element = target ? [button, primary, button + target] : [button, primary];
      for (const { theme, context, state } of STATES) {
        for (const property of ['transition', 'transition-property']) {
          const value = resolvedOrNull(css, element, property, theme, context) ?? '';
          expect(value, primary + target + ' in ' + state).not.toMatch(/(?:^|[\s,])(?:all|color|background(?:-color)?)(?=[\s,]|$)/);
        }
      }
    }
  }
});

test('disabled-controls-dim-their-text', () => {
  const entries: readonly DisabledControl[] = DISABLED_CONTROLS;
  for (const entry of entries) expect(disabledProblems(cascade(entry), entry), entry.why).toEqual([]);
  // Content's "Use as target" with main's fade put back in its own sheet fails (its entry reads that rule).
  const targets = entries.find((entry) => entry.stylesheet === 'gsc-targets.css')!;
  const faded = `${read('gsc-targets.css')}\n.gsc-targets-use:disabled { opacity: 0.5; }\n${read('styles.css')}`;
  expect(disabledProblems(faded, targets)).toEqual(STATES.map(({ state }) => `opacity 0.5 (${state})`));
  // A busy screenshot kind put back to pulsing fails, through its kinds' entry: an animation of opacity
  // names one of its classes on its subject. An icon pulsing inside a button (Capture now's) does not.
  const kinds = entries.find((entry) => entry.stylesheet === 'changes-panel.css')!;
  const pulsed = `${read('changes-panel.css')}\n${read('styles.css')}\n.changes-shot-kind-button[data-busy='true'] { animation: changes-pulse 0.9s ease-in-out infinite alternate; }`;
  expect(disabledProblems(pulsed, kinds)).toEqual(["pulses: .changes-shot-kind-button[data-busy='true'] { animation: changes-pulse 0.9s ease-in-out infinite alternate }"]);
  expect(fadingAnimations('@keyframes p { to { opacity: 0.3; } } .b[x] .icon { animation: p 1s; } .b:disabled { animation-name: p; }', ['.b'])).toEqual(['.b:disabled { animation-name: p }']);
  expect(fadingAnimations('@keyframes s { to { transform: rotate(1turn); } } .b { animation: s 1s; }', ['.b']), 'a spin is no fade').toEqual([]);
});

test('pressed-controls-draw-an-edge', () => {
  const chip = ['.c', ".c[aria-pressed='true']"];
  expect(edgeProblems(".c { border: 1px solid transparent; } .c[aria-pressed='true'] { border-color: var(--accent); }", chip, '--accent')).toEqual([]);
  expect(edgeProblems(".c { border: 1px solid transparent; } .c[aria-pressed='true'] { border-color: var(--other); }", chip, '--accent')).not.toEqual([]);
  // ... and a border that draws (council round 2): width and style, shorthand included.
  expect(edgeProblems(".c { border: 0 solid transparent; } .c[aria-pressed='true'] { border-color: var(--accent); }", chip, '--accent'), 'a zero-width border').not.toEqual([]);
  expect(edgeProblems(".c { border: 1px solid transparent; } .c[aria-pressed='true'] { border-style: none; border-color: var(--accent); }", chip, '--accent'), 'border-style: none').not.toEqual([]);
  expect(edgeProblems(".c { border: 1px hidden transparent; } .c[aria-pressed='true'] { border-color: var(--accent); }", chip, '--accent'), 'a hidden border').not.toEqual([]);

  const pairs: readonly ContrastPair[] = CONTRAST_PAIRS;
  const entries: readonly PressedEdge[] = PRESSED_EDGES;
  for (const entry of entries) {
    const css = cascade(entry);
    const selectors = new Set(parse(css).blocks.flatMap((block) => splitSelectors(block.at(-1) ?? '').map((s) => s.replace(/\s+/g, ' ').trim())));
    for (const selector of entry.element) expect(selectors.has(selector), `${entry.stylesheet} has ${selector}`).toBe(true);
    expect(edgeProblems(css, entry.element, entry.edge), entry.why).toEqual([]);
    for (const fill of entry.fills) {
      expect(
        pairs.some((p) => p.fg === entry.edge && p.bg === fill.bg && p.over === fill.over && p.min >= 3),
        `${entry.edge} on ${fill.bg}${fill.over ? ` over ${fill.over}` : ''} is a CONTRAST_PAIRS pair at 3:1 or more`,
      ).toBe(true);
    }
  }
});

test('state-edges-draw-their-shape', () => {
  // The resolver reads the style and width from the shorthand and the longhands alike.
  const term = ['.t', ".t[data-on='true']"];
  const sample = ".t { border: 1px dashed var(--faint); } .t[data-on='true'] { border-style: solid; border-color: var(--ok); }";
  expect(resolveOnElement(sample, term, 'border-style', 'light')).toBe('solid');
  expect(resolveOnElement(sample, ['.t'], 'border-style', 'light')).toBe('dashed');
  expect(resolveOnElement(sample, term, 'border-width', 'dark')).toBe('1px');
  // A forced-colours rule that changes the style is read in forced mode.
  const forcedSample = `${sample} @media (forced-colors: active) { .t { border-style: solid; } }`;
  expect(resolveOnElement(forcedSample, ['.t'], 'border-style', 'light', { forced: true })).toBe('solid');

  const pairs: readonly ContrastPair[] = CONTRAST_PAIRS;
  const entries: readonly StateEdge[] = STATE_EDGES;
  for (const entry of entries) {
    const css = read(entry.stylesheet);
    const selectors = new Set(parse(css).blocks.flatMap((block) => splitSelectors(block.at(-1) ?? '').map((s) => s.replace(/\s+/g, ' ').trim())));
    for (const selector of entry.element) expect(selectors.has(selector), `${entry.stylesheet} has ${selector}`).toBe(true);
    expect.soft(edgeProblems(css, entry.element, entry.edge), entry.why).toEqual([]);
    for (const { theme, context, state } of STATES) {
      expect.soft(resolveOnElement(css, entry.element, 'border-style', theme, context), `${entry.why}: style (${state})`).toBe(entry.style);
      expect.soft(resolveOnElement(css, entry.element, 'border-width', theme, context), `${entry.why}: width (${state})`).toBe(entry.width);
      // ... and under forced colours too (their rules read), where the style is all that says it.
      expect.soft(resolveOnElement(css, entry.element, 'border-style', theme, { ...context, forced: true }), `${entry.why}: style under forced colours (${state})`).toBe(entry.style);
      expect.soft(resolveOnElement(css, entry.element, 'border-width', theme, { ...context, forced: true }), `${entry.why}: width under forced colours (${state})`).toBe(entry.width);
    }
    // ... and the item at rest draws no edge of its own under forced colours (it would match a solid state).
    if (entry.rest !== undefined) {
      for (const { theme, context, state } of STATES) {
        expect.soft(resolveOnElement(css, entry.element.slice(0, 1), 'border-color', theme, { ...context, forced: true }), `${entry.why}: at rest under forced colours (${state})`).toBe('Canvas');
      }
    }
    const fills: StateEdge['fills'] = entry.fills;
    for (const fill of fills) {
      expect.soft(
        pairs.some((p) => p.fg === entry.edge && p.bg === fill.bg && p.over === fill.over && p.under === fill.under && p.min >= 3),
        `${entry.edge} on ${fill.bg}${fill.over ? ` over ${fill.over}` : ''}${fill.under ? ` over ${fill.under}` : ''} is a CONTRAST_PAIRS pair at 3:1 or more`,
      ).toBe(true);
    }
  }
});

test('field-edges-reach-three-to-one', () => {
  // The resolver takes the edge from the shorthand, and a later shadow on the same element is read.
  const field = ['.f'];
  expect(edgeProblems('.f { border: 1px solid var(--switch-off); box-shadow: none; }', field, '--switch-off')).toEqual([]);
  expect(edgeProblems('.f { border: 1px solid transparent; box-shadow: var(--e-raised); }', field, '--switch-off'), 'Signal\'s outline alone').not.toEqual([]);
  expect(resolveOnElement('.f { border: 1px solid var(--switch-off); box-shadow: none; } .f { box-shadow: var(--e-raised); }', field, 'box-shadow', 'dark')).toBe('var(--e-raised)');

  const pairs: readonly ContrastPair[] = CONTRAST_PAIRS;
  const entries: readonly FieldEdge[] = FIELD_EDGES;
  for (const entry of entries) {
    const css = read(entry.stylesheet);
    const selectors = new Set(parse(css).blocks.flatMap((block) => splitSelectors(block.at(-1) ?? '').map((s) => s.replace(/\s+/g, ' ').trim())));
    for (const selector of entry.element) expect(selectors.has(selector), `${entry.stylesheet} has ${selector}`).toBe(true);
    expect.soft(edgeProblems(css, entry.element, entry.edge), entry.why).toEqual([]);
    for (const { theme, context, state } of STATES) {
      expect.soft(resolveOnElement(css, entry.element, 'border-style', theme, context), `${entry.why}: style (${state})`).toBe('solid');
      expect.soft(resolveOnElement(css, entry.element, 'border-width', theme, context), `${entry.why}: width (${state})`).toBe(entry.width);
      // ... and no shadow at rest: the border is the whole edge.
      expect.soft(resolveOnElement(css, entry.element, 'box-shadow', theme, context), `${entry.why}: shadow (${state})`).toBe('none');
    }
    for (const fill of entry.fills) {
      expect.soft(
        pairs.some((p) => p.fg === entry.edge && p.bg === fill.bg && p.over === undefined && p.alpha === undefined && p.min >= 3),
        `${entry.edge} on ${fill.bg} is a CONTRAST_PAIRS pair at 3:1 or more`,
      ).toBe(true);
    }
  }
});

test('no-other-stylesheet-declares-root-tokens', () => {
  for (const name of STYLESHEETS) {
    if (name === TOKENS_STYLESHEET) continue;
    for (const d of customProperties(read(name))) {
      expect(d.context.some(onRoot), `${name}: ${d.property} in ${d.context.join(' > ')}`).toBe(false);
    }
  }
});

test('tokens-load-before-every-other-stylesheet', () => {
  const main = read('main.tsx');
  const imports = [...main.matchAll(/^import\s+(?:[^'"\n]+from\s+)?'([^']+)';/gm)].map((m) => m[1] ?? '');
  // First stylesheet imported, and before `App`, whose components import the feature stylesheets.
  expect(imports.filter((path) => path.endsWith('.css'))[0]).toBe(`./${TOKENS_STYLESHEET}`);
  expect(imports.indexOf(`./${TOKENS_STYLESHEET}`)).toBeLessThan(imports.indexOf('./App'));
  // `loadsBefore` is the real order: styles.css comes after `App`, and the feature stylesheets an entry
  // reads before it are not imported here (their components import them, inside `App`).
  expect(imports.indexOf('./styles.css')).toBeGreaterThan(imports.indexOf('./App'));
  const entries: readonly ({ readonly stylesheet: string } & LoadsBefore)[] = [
    ...TEXT_COLOUR_RULES,
    ...FOCUS_RING_RULES,
    ...FORCED_COLOURS_BUSY,
    ...FORCED_COLOURS_PRESSED,
    ...FORCED_COLOURS_KEPT,
    ...DISABLED_CONTROLS,
    ...PRESSED_EDGES,
  ];
  for (const entry of entries) {
    for (const later of entry.loadsBefore ?? []) {
      expect(later, `${entry.stylesheet} loads before ${later}`).toBe('styles.css');
      expect(imports, `main.tsx imports ${entry.stylesheet}`).not.toContain(`./${entry.stylesheet}`);
      expect(entry.stylesheet).not.toBe('styles.css');
    }
  }
});

/** Keywords a colour-bearing value on a surface may hold besides `var()` of a Signal token or alias. */
const SURFACE_COLOUR_WORDS = new Set(['transparent', 'currentcolor', 'inherit', 'none', 'solid', 'dashed', 'dotted', 'double', 'inset', 'color-mix', 'in', 'srgb', 'calc', 'min', 'max', 'clamp']);
/** The Window Controls Overlay's environment variables (lengths, never colours), as the chrome row's insets read them (specs/tabs.feature.md, The row is the window's title bar). */
const OVERLAY_ENV_WORDS = new Set(['env', 'titlebar-area-x', 'titlebar-area-y', 'titlebar-area-width', 'titlebar-area-height']);
/** `text-decoration`'s line and style keywords: not colours (a colour in it still needs the allowlist). */
const TEXT_DECORATION_WORDS = new Set(['underline', 'overline', 'line-through', 'wavy']);
/** The CSS system colours, allowed in a surface rule only under `@media (forced-colors: active)`. */
const SYSTEM_COLOURS = new Set<string>(FORCED_COLOURS_SYSTEM_COLOURS);
/** A literal colour in any property: hex or a colour function. */
const COLOUR_LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/i;
/** Properties whose value can carry a colour (these, and custom properties, get the colour allowlist).
 * Not a table's `border-collapse` or `border-spacing`: keywords and lengths, never a colour. */
const COLOUR_PROPERTY = /^(?:color|background(?:-color|-image)?|border(?:-(?!collapse$|spacing$)[a-z-]+)?|outline(?:-color)?|box-shadow|text-shadow|fill|stroke|caret-color|accent-color|text-decoration(?:-color)?|column-rule(?:-color)?)$/;

/**
 * Every `forced-color-adjust` declaration among `declarations` (of `stylesheet`) whose selector
 * FORCED_COLOURS_KEPT does not name for that stylesheet: only the kept status marks may opt out of
 * forced colours, and only with `none` (`auto`, on a kept mark too: handing an element back is not supported yet). The
 * selector is the declaration's nearest enclosing one, so an opt-out nested in an at-rule
 * (`.x { @media (forced-colors: active) { … } }`) is matched on `.x`; each selector of its list must be named.
 */
function forcedAdjustProblems(declarations: readonly Declaration[], stylesheet: string, label: string): string[] {
  const kept = new Set<string>(
    (FORCED_COLOURS_KEPT as readonly ForcedColoursBusy[]).filter((entry) => entry.stylesheet === stylesheet).flatMap((entry) => entry.element.map((s) => s.replace(/\s+/g, ' ').trim())),
  );
  const problems: string[] = [];
  for (const d of declarations) {
    if (d.property !== 'forced-color-adjust') continue;
    const selector = [...d.context].reverse().find((level) => !level.startsWith('@'));
    const unnamed = selector === undefined ? ['(no selector)'] : splitSelectors(selector).map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => !kept.has(s));
    if (unnamed.length > 0) problems.push(`${label}: ${unnamed.join(', ')} sets forced-color-adjust, but FORCED_COLOURS_KEPT does not name it`);
    // A kept mark only opts out: `auto` in a nested block would hand it back, unseen by the cascade test.
    else if (d.value.trim() !== 'none') problems.push(`${label}: ${selector} sets forced-color-adjust: ${d.value}, but a kept mark only sets none`);
  }
  return problems;
}

/**
 * What breaks `surface`'s rules in `css` (design-tokens.feature.md, surface-rules-read-signal-tokens).
 * A rule is the surface's when any selector in any level of its context names one of the surface's
 * classes (`selectorPrefix` itself, or it followed by `-…`, on a class boundary: `.palette`,
 * `.chrome .palette-option`; never `.palettes` or `.x-palette`), or when it sits in a `@keyframes`
 * whose name is the prefix's stem or starts with it and `-` (`palette-in`). A surface that lists its
 * `classes` owns only those (each exact, or a `-*` family) and only its listed `keyframes`.
 */
function surfaceProblems(css: string, surface: SignalSurface): { problems: string[]; checked: number; typeRules: number } {
  // The aliases still declared: a removed one is no longer a token a rule may read.
  const aliases = new Set<string>(MIGRATION.filter((row) => row.kind === 'alias' && row.removed !== true).map((row) => row.legacy));
  const tracking = new Map<string, string>(SIGNAL_TOKENS.type.map((token) => [token.name, token.tracking]));
  // The weights BUNDLED_FONTS has per family, and each type token's family (its shorthand's first one).
  const weightsOf = (family: string) => new Set(BUNDLED_FONTS.filter((font) => font.family === family).map((font) => String(font.weight)));
  const familyOf = new Map<string, string>(
    SIGNAL_TOKENS.type.map((token) => [token.name, (/^\S+\s+\S+\s+(.*)$/.exec(token.light)?.[1] ?? '').split(',')[0]!.trim().replace(/^(['"])(.*)\1$/, '$2')]),
  );
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // A surface with no prefix lists its classes, so the stem is used only with a prefix.
  const stem = escape((surface.selectorPrefix ?? '').replace(/^\./, ''));
  // Listed classes: `.x` exactly, or `.x-*` as `.x` and its `-…` family; otherwise the prefix's family.
  const pattern =
    surface.classes === undefined
      ? `\\.${stem}(?:-[\\w-]+)?`
      : `\\.(?:${surface.classes.map((name) => (name.endsWith('-*') ? `${escape(name.slice(1, -2))}(?:-[\\w-]+)?` : escape(name.slice(1)))).join('|')})`;
  const ownClass = new RegExp(`${pattern}(?![\\w-])`);
  const ownKeyframes =
    surface.classes === undefined
      ? new RegExp(`^@keyframes\\s+${stem}(?:-[\\w-]+)?$`)
      : new RegExp(`^@keyframes\\s+(?:${(surface.keyframes ?? []).map(escape).join('|') || '(?!)'})$`);
  const owns = (context: readonly string[]) =>
    context.some((level) => (level.startsWith('@') ? ownKeyframes.test(level) : level.split(',').some((selector) => ownClass.test(selector))));
  const all = parse(css).declarations;
  const own = all.filter((d) => owns(d.context));
  // A component-scoped custom property (`--tone-ink`): declared in this stylesheet, neither a Signal nor a legacy name.
  const legacy = new Set<string>(MIGRATION.map((row) => row.legacy));
  const reserved = (name: string) => SIGNAL_NAMES.has(name) || legacy.has(name);
  const components = new Set(all.filter((d) => d.property.startsWith('--') && !reserved(d.property)).map((d) => d.property));
  const problems: string[] = [];
  // A listed class or keyframes must still name a rule: a stale entry guards nothing.
  const { blocks } = parse(css);
  for (const name of surface.classes ?? []) {
    const one = new RegExp(`\\.${name.endsWith('-*') ? `${escape(name.slice(1, -2))}(?:-[\\w-]+)?` : escape(name.slice(1))}(?![\\w-])`);
    if (!blocks.some((context) => context.some((level) => !level.startsWith('@') && one.test(level)))) problems.push(`${surface.name}: listed class ${name} names no rule`);
  }
  for (const name of surface.keyframes ?? []) {
    if (!blocks.some((context) => context.some((level) => new RegExp(`^@keyframes\\s+${escape(name)}$`).test(level)))) problems.push(`${surface.name}: listed keyframes ${name} names no rule`);
  }
  // Only the status marks FORCED_COLOURS_KEPT names may opt out of forced colours.
  problems.push(...forcedAdjustProblems(own, surface.stylesheet, surface.name));
  const byBlock = new Map<number, Declaration[]>();
  for (const d of own) {
    byBlock.set(d.block, [...(byBlock.get(d.block) ?? []), d]);
    const label = `${surface.name}: ${d.context.join(' > ')} { ${d.property}: ${d.value} }`;
    if (/var\(\s*--[\w-]+\s*,/.test(d.value)) problems.push(`${label}: a var() fallback`);
    for (const [, name] of d.value.matchAll(/var\(\s*(--[\w-]+)/g)) {
      if (!SIGNAL_NAMES.has(name!) && !aliases.has(name!) && !components.has(name!)) problems.push(`${label}: ${name} is neither a Signal token, an alias nor a component property`);
    }
    if (d.property.startsWith('--') && reserved(d.property)) problems.push(`${label}: ${d.property} is a token: only tokens.css declares it`);
    if (COLOUR_LITERAL.test(d.value)) problems.push(`${label}: a literal colour (hex or a colour function)`);
    if (d.property === '--list-row-visibility') {
      if (d.value !== 'visible' && d.value !== 'auto') problems.push(`${label}: expected a list visibility state`);
    } else if (COLOUR_PROPERTY.test(d.property) || d.property.startsWith('--')) {
      // Only var() of a token (no fallback), the keywords above, numbers and lengths.
      const rest = d.value.replace(/var\(\s*--[\w-]+\s*\)/g, ' ').toLowerCase();
      const words = rest.replace(/-?\d*\.?\d+[a-z%]*/g, ' ').match(/[a-z][\w-]*/g) ?? [];
      const decoration = d.property.startsWith('text-decoration');
      // Inside `@media (forced-colors: active)` only, the CSS system colours (GrayText for a busy button).
      const forced = d.context.some((level) => FORCED_COLOURS_MEDIA.test(level));
      const strays = words.filter(
        (word) =>
          !SURFACE_COLOUR_WORDS.has(word) && !(d.property.startsWith('--') && OVERLAY_ENV_WORDS.has(word)) && !(decoration && TEXT_DECORATION_WORDS.has(word)) && !(forced && SYSTEM_COLOURS.has(word)),
      );
      if (rest.includes('#') || strays.length > 0) problems.push(`${label}: a literal colour (${rest.includes('#') ? '#' : strays.join(', ')})`);
    }
    if (['font-size', 'font-family', 'line-height'].includes(d.property)) problems.push(`${label}: type comes from a --text-* token`);
  }
  let typeRules = 0;
  for (const declarations of byBlock.values()) {
    const fonts = declarations.filter((d) => d.property === 'font');
    const spacing = declarations.filter((d) => d.property === 'letter-spacing').at(-1);
    const token = fonts.length === 0 ? undefined : /^var\((--text-[\w-]+)\)$/.exec(fonts.at(-1)!.value)?.[1];
    const label = `${surface.name}: ${declarations[0]!.context.join(' > ')}`;
    // A --focus-ring (a box-shadow, which forced colours drop) needs an outline they draw: a non-zero
    // width that isn't `none`, e.g. `outline: 2px solid transparent`.
    if (declarations.some((d) => d.property === 'box-shadow' && /var\(\s*--focus-ring\s*\)/.test(d.value))) {
      const outline = declarations.filter((d) => d.property === 'outline').at(-1)?.value ?? '';
      if (!/(?:^|\s)(?:\d*\.)?\d*[1-9]\d*(?:\.\d+)?(?:px|em|rem)?(?:\s|$)/.test(outline) || /(?:^|\s)none(?:\s|$)/.test(outline)) {
        problems.push(`${label}: --focus-ring needs an outline forced colours draw (outline: 2px solid transparent), not \`${outline || 'none set'}\``);
      }
    }
    // A weight must be one the rule's own type token's family is bundled in. A rule without its own
    // `font` is checked against Geist (what every surface rule inherits today), not its real inherited family.
    const weight = declarations.filter((d) => d.property === 'font-weight').at(-1);
    const ownToken = /^var\((--text-[\w-]+)\)$/.exec(declarations.filter((d) => d.property === 'font').at(-1)?.value ?? '')?.[1];
    const family = (ownToken !== undefined && familyOf.get(ownToken)) || 'Geist';
    if (weight !== undefined && !weightsOf(family).has(weight.value)) problems.push(`${label}: font-weight ${weight.value} is not bundled for ${family}`);
    if (fonts.length > 0 && (token === undefined || !tracking.has(token))) problems.push(`${label}: font is not a --text-* token (${fonts.at(-1)!.value})`);
    if (token !== undefined && tracking.has(token)) {
      typeRules += 1;
      const wanted = tracking.get(token)!;
      if (wanted !== '0' && spacing === undefined) problems.push(`${label}: ${token} needs letter-spacing: ${wanted} beside it`);
      if (spacing !== undefined && spacing.value !== wanted) problems.push(`${label}: letter-spacing ${spacing.value} is not ${token}'s ${wanted}`);
    } else if (spacing !== undefined) {
      problems.push(`${label}: letter-spacing without a --text-* font in the same rule`);
    }
  }
  return { problems, checked: own.length, typeRules };
}

test('surface-rules-read-signal-tokens', () => {
  const palette: SignalSurface = { name: 'fixture', stylesheet: 'n/a', selectorPrefix: '.palette' };
  const problemsIn = (css: string, surface = palette) => surfaceProblems(css, surface).problems;
  // The guard itself: each of these must be caught.
  const caught: Record<string, string> = {
    'mixed selector list': '.foo, .palette-option { color: #fff; }',
    'ancestor-qualified selector': '.chrome .palette-option { background: var(--bg-surface); color: red; }',
    'var( with a space': '.palette { border: 1px solid var( --palette-edge); }',
    'named colour': '.palette-hit { color: rebeccapurple; }',
    'colour in a palette keyframe': '@keyframes palette-in { from { background: #ffffff; } }',
    'caps without its letter-spacing': '.palette-group-label { font: var(--text-caps); }',
    'body with caps letter-spacing': '.palette-option { font: var(--text-body); letter-spacing: 0.06em; }',
    'a var() fallback': '.palette { color: var(--text, black); }',
    'a gradient background-image': '.palette-sheet { background-image: linear-gradient(red, blue); }',
    'a var() fallback outside colour': '.palette { padding: var(--space-4, 7px); }',
    'color: unset': '.palette-option { color: unset; }',
    'Geist Mono at 500': '.palette-kbd { font: var(--text-mono); font-weight: 500; }',
    'redeclaring a Signal token': '.palette { --bg-surface: tomato; }',
    'redeclaring a legacy name': '.palette { --palette-bg: red; background: var(--palette-bg); }',
    'reading a removed alias': '.palette { background: var(--palette-bg); }',
    'a component property with a literal colour': '.palette { --x: rgb(1 2 3); }',
    'a colour function in filter': '.palette { filter: drop-shadow(0 0 2px rgb(255 0 0)); }',
    'hex in scrollbar-color': '.palette-list { scrollbar-color: #f00 #00f; }',
    'focus ring with outline: 0': '.palette-x:focus-visible { outline: 0; box-shadow: var(--focus-ring); }',
    'focus ring with no outline': '.palette-x:focus-visible { box-shadow: var(--focus-ring); }',
    'a system colour outside forced colours': ".palette-x[aria-disabled='true'] { color: GrayText; }",
    'a named colour inside forced colours': "@media (forced-colors: active) { .palette-x[aria-disabled='true'] { color: red; } }",
    'a system colour under another media query': "@media (prefers-contrast: more) { .palette-x { border-color: GrayText; } }",
    'forced-color-adjust on a selector FORCED_COLOURS_KEPT does not name': '.palette-x { forced-color-adjust: none; }',
  };
  for (const [name, css] of Object.entries(caught)) expect(problemsIn(css), name).not.toEqual([]);
  // ... and these pass: a token rule, a class-boundary miss, a caps rule with its tracking.
  expect(problemsIn('.palette-group-label { font: var(--text-caps); letter-spacing: 0.06em; color: var(--text-muted); }')).toEqual([]);
  expect(problemsIn('.palette { box-shadow: var(--e-ring), inset 0 0 0 100vmax var(--bg-hover); border: 0; }')).toEqual([]);
  // A component-scoped property (the values step's --tone-ink pattern), and text-decoration's keywords.
  expect(problemsIn('.palette { --tone-ink: var(--ok-ink); color: var(--tone-ink); }')).toEqual([]);
  // Only the list's two layout states. A colour, token fallback or an
  // unrelated property still fails the check.
  for (const value of ['visible', 'auto']) {
    expect(problemsIn(`.palette { --list-row-visibility: ${value}; content-visibility: var(--list-row-visibility); }`)).toEqual([]);
    expect(problemsIn(`.palette { --tone-ink: ${value}; }`)).not.toEqual([]);
  }
  for (const value of ['red', 'hidden', 'var(--ok-ink)', 'var(--ok, auto)']) {
    expect(problemsIn(`.palette { --list-row-visibility: ${value}; }`)).not.toEqual([]);
  }
  expect(problemsIn('.palette-hit { text-decoration: underline; }')).toEqual([]);
  // A table's border-collapse and border-spacing hold no colour; a border colour still does.
  expect(problemsIn('.palette-table { border-collapse: separate; border-spacing: 0 2px; }')).toEqual([]);
  expect(problemsIn('.palette-table { border-bottom: 1px solid red; }')).not.toEqual([]);
  // A focus ring forced colours still draw (they drop box-shadows): a transparent outline beside it.
  expect(problemsIn('.palette-x:focus-visible { outline: 2px solid transparent; outline-offset: 2px; box-shadow: var(--focus-ring); }')).toEqual([]);
  // A busy state shown only by colour stays visible under forced colours: a system colour, in that block only.
  expect(problemsIn("@media (forced-colors: active) { .palette-x[aria-disabled='true'] { color: GrayText; border-color: GrayText; } }")).toEqual([]);
  // ... but a mark FORCED_COLOURS_KEPT names, in its stylesheet, may keep its colours.
  const rail: SignalSurface = { name: 'fixture rail', stylesheet: 'styles.css', selectorPrefix: '.seo', classes: ['.seo-rail-*'] };
  expect(surfaceProblems('.seo-rail-dot { forced-color-adjust: none; }', rail).problems).toEqual([]);
  expect(surfaceProblems('.seo-rail-dot, .seo-rail-x { forced-color-adjust: none; }', rail).problems.join()).toContain('.seo-rail-x sets forced-color-adjust');
  // A kept mark's opt-out inside a nested at-rule is matched on its nearest selector, not the at-rule.
  expect(surfaceProblems('.seo-rail-dot { @media (forced-colors: active) { forced-color-adjust: none; } }', rail).problems).toEqual([]);
  expect(surfaceProblems('@media (forced-colors: active) { .seo-rail-dot { forced-color-adjust: none; } }', rail).problems).toEqual([]);
  expect(surfaceProblems('.seo-rail-x { @media (forced-colors: active) { forced-color-adjust: none; } }', rail).problems.join()).toContain('.seo-rail-x sets forced-color-adjust');
  expect(surfaceProblems('.table-row { color: red; }', { name: 'tab', stylesheet: 'n/a', selectorPrefix: '.tab' }).checked).toBe(0);
  expect(surfaceProblems('.palettes, .x-palette { color: red; }', palette).checked).toBe(0);
  // A surface that lists its classes (the SEO sidebar's frame, under the `.seo` prefix every panel
  // shares) owns exactly those, a `-*` entry its family, and only its listed keyframes.
  const frame: SignalSurface = {
    name: 'fixture frame',
    stylesheet: 'n/a',
    selectorPrefix: '.seo',
    classes: ['.seo', '.seo-panel', '.seo-chip', '.seo-rail-*'],
    keyframes: ['seo-panel-in'],
  };
  const checkedIn = (css: string) => surfaceProblems(css, frame).checked;
  for (const own of ['.seo', '.seo-panel', '.seo-chip', '.seo-rail', '.seo-rail-item', '.seo-rail-dot[data-status=x]', '.x .seo-rail-tip']) {
    expect(checkedIn(`${own} { color: red; }`), own).toBe(1);
  }
  expect(checkedIn('@keyframes seo-panel-in { from { color: red; } }')).toBe(1);
  // Panel interiors share the prefix but are not the frame's: an exact class never takes its family.
  for (const panel of ['.seo-links', '.seo-panel-tools', '.seo-chip-button', '.seo-chips', '.seo-toggle', '.seo-railway', '.x-seo-rail', '.seos']) {
    expect(checkedIn(`${panel} { color: red; }`), panel).toBe(0);
  }
  expect(checkedIn('@keyframes seo-ring-fill { from { color: red; } }')).toBe(0);
  expect(checkedIn('@keyframes seo-panel-in-more { from { color: red; } }')).toBe(0);
  // Every listed class and keyframes names a rule: a stale one fails, a family needs only one member.
  const listed: SignalSurface = { ...frame, classes: ['.seo', '.seo-rail-*'], keyframes: ['seo-panel-in'] };
  const sheet = '.seo { color: var(--text); } .seo-rail-item { color: var(--text-muted); } @keyframes seo-panel-in { from { opacity: 0; } }';
  expect(surfaceProblems(sheet, listed).problems).toEqual([]);
  expect(surfaceProblems(sheet, { ...listed, classes: ['.seo', '.seo-rail-*', '.seo-gone'] }).problems.join()).toContain('.seo-gone names no rule');
  expect(surfaceProblems(sheet, { ...listed, classes: ['.seo', '.seo-rail'] }).problems.join()).toContain('.seo-rail names no rule');
  expect(surfaceProblems(sheet, { ...listed, classes: ['.seo', '.seo-rail-*', '.seo-absent-*'] }).problems.join()).toContain('.seo-absent-* names no rule');
  expect(surfaceProblems(sheet, { ...listed, keyframes: ['seo-panel-in', 'seo-gone-in'] }).problems.join()).toContain('seo-gone-in names no rule');
  // A surface whose classes share no prefix (the browser chrome) owns exactly its listed classes and keyframes.
  const chrome: SignalSurface = { name: 'fixture chrome', stylesheet: 'n/a', classes: ['.tabstrip', '.tab', '.address-*'], keyframes: ['tab-spin'] };
  const chromeChecks = (css: string) => surfaceProblems(css, chrome).checked;
  for (const own of ['.tabstrip', '.tab', ".tab[data-active='true']", '.tab:has(.tab-main:focus-visible)', '.address', '.address-input']) {
    expect(chromeChecks(`${own} { color: red; }`), own).toBe(1);
  }
  for (const other of ['.tabs', '.tab-profile', '.tabstrip-x', '.addressbook', '.x-tab']) expect(chromeChecks(`${other} { color: red; }`), other).toBe(0);
  expect(chromeChecks('@keyframes tab-spin { from { color: red; } }')).toBe(1);
  expect(chromeChecks('@keyframes tab-spin-more { from { color: red; } }')).toBe(0);

  const surfaces: readonly SignalSurface[] = SIGNAL_SURFACES;
  expect(surfaces.length).toBeGreaterThan(0);
  for (const surface of surfaces) {
    // Listed classes sit under the prefix (when there is one), keyframes come only with them, and a
    // surface with no prefix lists its classes.
    const prefix = surface.selectorPrefix;
    if (prefix === undefined) expect(surface.classes, `${surface.name}: no prefix, so its classes are listed`).toBeDefined();
    else for (const name of surface.classes ?? []) expect(name === prefix || name.startsWith(`${prefix}-`), `${surface.name}: ${name}`).toBe(true);
    if (surface.keyframes !== undefined) expect(surface.classes, `${surface.name}: keyframes need classes`).toBeDefined();
    const result = surfaceProblems(read(surface.stylesheet), surface);
    expect(result.checked, surface.name).toBeGreaterThan(0);
    expect(result.problems, surface.name).toEqual([]);
    expect(result.typeRules, `${surface.name} reads the --text-* tokens`).toBeGreaterThan(0);
  }
});

test('narrow-panel-fits-resolve', () => {
  const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();
  const fits: readonly NarrowPanelFit[] = NARROW_PANEL_FITS;
  for (const fit of fits) {
    const index = selectorIndex(read(fit.stylesheet));
    const own = index.get(fit.selector) ?? [];
    const top = own.filter((d) => d.outer.length === 0);
    const inside = fit.query === null ? top : own.filter((d) => d.outer.length === 1 && collapse(d.outer[0]!) === fit.query);
    for (const [property, value] of Object.entries(fit.set)) {
      const last = inside.filter((d) => d.property === property).at(-1);
      expect(last?.value, `${fit.stylesheet}: ${fit.selector} { ${property} }${fit.query === null ? '' : ` in ${fit.query}`}`).toBe(value);
      if (fit.query !== null) {
        // After every declaration of the property on the selector at the top level or in a wider query of
        // the same container (a larger `width <` bound): at the same weight the later rule wins.
        const bound = (query: string) => Number(/^@container (\S+) \(width < (\d+)px\)$/.exec(collapse(query))?.[2] ?? NaN);
        const query = fit.query;
        const wider = (d: { readonly outer: readonly string[] }) => d.outer.length === 1 && collapse(d.outer[0]!).split(' (')[0] === query.split(' (')[0] && bound(d.outer[0]!) > bound(query);
        const outside = own.filter((d) => d.property === property && (d.outer.length === 0 || wider(d)));
        const lastOutside = Math.max(-1, ...outside.map((d) => d.order));
        expect(last!.order, `${fit.selector} { ${property} }: its ${fit.query} after the rules it overrides`).toBeGreaterThan(lastOutside);
      }
      for (const before of fit.after ?? []) {
        const theirs = (index.get(before) ?? []).filter((d) => d.outer.length === 0 && d.property === property);
        expect(last!.order, `${fit.selector} { ${property} } after ${before}'s`).toBeGreaterThan(Math.max(-1, ...theirs.map((d) => d.order)));
      }
    }
    for (const property of fit.absent ?? []) expect(top.filter((d) => d.property === property), `${fit.stylesheet}: ${fit.selector} sets no ${property}`).toEqual([]);
    if (fit.container !== undefined) {
      const home = fit.container.stylesheet === undefined ? index : selectorIndex(read(fit.container.stylesheet));
      const declared = (home.get(fit.container.selector) ?? []).filter((d) => d.outer.length === 0 && d.property === 'container');
      expect(declared.at(-1)?.value, `${fit.container.selector} is the query's container`).toBe(fit.container.value);
      expect(fit.query, `${fit.selector}: the query names that container`).toMatch(new RegExp(`^@container ${fit.container.value.split(' / ')[0]} \\(`));
    }
  }
});

test('projects-sheet-stacks-by-its-own-width', () => {
  const narrow = PROJECTS_SHEET_NARROW;
  const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();
  // Rules looked up by selector (the index the cascade checks use).
  const index = selectorIndex(read(narrow.stylesheet));
  // The sheet is the named container.
  expect((index.get(narrow.sheet) ?? []).some((d) => d.outer.length === 0 && d.property === 'container' && collapse(d.value) === narrow.container)).toBe(true);
  // The stack rule sits in that container's query (never a viewport @media).
  const stack = (index.get(narrow.stack.selector) ?? []).filter((d) => d.property === narrow.stack.property && d.value === narrow.stack.value);
  expect(stack.length, `${narrow.stack.selector} { ${narrow.stack.property}: ${narrow.stack.value} }`).toBeGreaterThan(0);
  for (const d of stack) expect(d.outer.map(collapse)).toEqual([narrow.query]);
  // Every container query of a Projects rule names the sheet's container.
  for (const name of narrow.stylesheets) {
    for (const [selector, entries] of selectorIndex(read(name))) {
      if (!/\.projects?-/.test(selector)) continue;
      for (const d of entries) {
        const query = d.outer.find((level) => level.startsWith('@container'));
        if (query !== undefined) expect(collapse(query), `${name}: ${selector}`).toMatch(/^@container projects \(/);
      }
    }
  }
  // Bulk add's fieldsets shrink.
  const shrink = (selectorIndex(read(narrow.shrink.stylesheet)).get(narrow.shrink.selector) ?? []).filter((d) => d.outer.length === 0 && d.property === narrow.shrink.property);
  expect(shrink.at(-1)?.value).toBe(narrow.shrink.value);
});

test('hex-colours-do-not-grow', () => {
  let count = 0;
  for (const name of STYLESHEETS) {
    if (name === TOKENS_STYLESHEET) continue;
    count += stripComments(read(name)).match(/#[0-9a-f]{3,8}\b/gi)?.length ?? 0;
  }
  expect(count).toBeLessThanOrEqual(HEX_COLOUR_RATCHET);
});

// ---- Tailwind, fenced (TAILWIND_FENCE; design-tokens.feature.md and agent-surfaces.feature.md, tailwind-stays-fenced)
//
// How the guards above treat the agent panel's Tailwind source (`TAILWIND_FENCE.stylesheet`, a `.tw.css`).
// It is a renderer stylesheet, so STYLESHEETS and RENDERER_SOURCES hold it:
// - parsed, and passing: no-other-stylesheet-declares-root-tokens (its custom properties sit in `@theme
//   inline`, never on `:root`), removed-legacy-tokens-are-gone, graphics-only-colours-draw-no-text (no rule
//   sets a text colour, and its `@theme` colours read no graphics-only token), cascade-checks-read-every-at-rule
//   (its declarations sit in an at-rule with no selector, which no cascade applies), body-sets-the-base-type (no
//   root or body rule, no `font` or `font-family`), only-kept-marks-opt-out-of-forced-colours and
//   hex-colours-do-not-grow (no hex);
// - exempt: surface-rules-read-signal-tokens and the cascade guards (text colour and type, focus rings, forced
//   colours, disabled controls, pressed and state edges) resolve the selectors their entries name, and the source
//   has none: its rules are generated from class strings. So tailwind-stays-fenced checks what Tailwind
//   generates from it (compiled here by Tailwind's own compiler, as `@tailwindcss/vite` builds it) and, for the
//   house rules on states, the vendored components' class strings.

const APP_REQUIRE = createRequire(fileURLToPath(new URL('../../package.json', import.meta.url)));
const FENCE_BASE = path.dirname(`${RENDERER}${TAILWIND_FENCE.stylesheet}`);

/** The fenced stylesheet compiled by Tailwind itself, its imports read from the app's own `tailwindcss`. */
const compileFence = (css: string) =>
  compile(css, {
    base: FENCE_BASE,
    loadStylesheet: async (id) => {
      const file = APP_REQUIRE.resolve(id);
      return { path: file, base: path.dirname(file), content: readFileSync(file, 'utf8') };
    },
  });

/** Whether Tailwind's output has a rule for the class `name` (`tw:hover:bg-accent` is `.tw\:hover\:bg-accent…`). */
const generates = (css: string, name: string) => {
  const selector = `.${name.replace(/[^\w-]/g, (ch) => `\\${ch}`)}`;
  return new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w\\\\-])`).test(css);
};

/** The fenced stylesheet's top-level statements (`@import …`, `@source …`) and its `@theme inline` entries. */
function fenceSource(css: string): { statements: string[]; themes: number; theme: [string, string][] } {
  const text = stripComments(css);
  const blocks = [...text.matchAll(/@theme\s+inline\s*\{([^{}]*)\}/g)];
  const outside = blocks.reduce((rest, block) => rest.replace(block[0], ''), text);
  return {
    statements: outside.split(';').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean),
    themes: blocks.length,
    theme: (blocks[0]?.[1] ?? '')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((entry) => [entry.slice(0, entry.indexOf(':')).trim(), entry.slice(entry.indexOf(':') + 1).trim().replace(/\s+/g, ' ')] as [string, string]),
  };
}

/** A Signal type row's size and line height (`400 12px/1.4 Geist, …` → `12px`, `1.4`). */
const sizeOf = (token: string) => {
  const row = SIGNAL_TOKENS.type.find((t) => t.name === token)!;
  const [, size, height] = /^\d+\s+(\d+px)\/([\d.]+)\s/.exec(row.light)!;
  return { size: size!, height: height!, tracking: row.tracking };
};

/** Properties whose value is a colour in Tailwind's output. */
const GENERATED_COLOUR_PROPERTY = /^(?:color|background-color|border(?:-[a-z]+)*-color|outline-color|fill|stroke|caret-color|accent-color|text-decoration-color|--tw-[\w-]*color)$/;

test('tailwind-stays-fenced', async () => {
  const fence = TAILWIND_FENCE;
  const signal = (name: string) => SIGNAL_NAMES.has(name);
  const raw = read(fence.stylesheet);
  const source = fenceSource(raw);

  // The source: Tailwind's theme as a reference, with the prefix, and its utilities, scanning only `sources`
  // (no preflight: neither `tailwindcss` nor `tailwindcss/preflight.css`), and nothing but one `@theme inline`.
  expect(source.statements.filter((s) => s.startsWith('@import ')).map((s) => s.slice('@import '.length))).toEqual([...fence.imports]);
  expect(source.statements.filter((s) => s.startsWith('@source ')).map((s) => s.slice('@source '.length).replace(/^'(.*)'$/, '$1'))).toEqual([...fence.sources]);
  expect(source.statements.filter((s) => !/^@(?:import|source) /.test(s)), 'only imports and sources outside the theme').toEqual([]);
  expect(stripComments(raw)).not.toMatch(/preflight|@import\s+['"]tailwindcss['"]/);
  expect(source.themes).toBe(1);
  for (const pattern of fence.sources) expect(path.resolve(FENCE_BASE, pattern).startsWith(RENDERER), pattern).toBe(true);

  // The theme: each listed namespace cleared, then exactly the listed values, every one a Signal token's.
  const expected: [string, string][] = [
    ...fence.cleared.map((name): [string, string] => [name, 'initial']),
    ...Object.entries(fence.colours).map(([name, value]): [string, string] => [`--color-${name}`, value.startsWith('--') ? `var(${value})` : value]),
    ...Object.entries(fence.type).flatMap(([name, token]): [string, string][] => [
      [`--text-${name}`, sizeOf(token).size],
      [`--text-${name}--line-height`, sizeOf(token).height],
    ]),
    ...Object.entries(fence.radius).map(([name, token]): [string, string] => [`--radius-${name}`, `var(${token})`]),
    ['--spacing', `var(${fence.spacing})`],
  ];
  expect(new Set(source.theme.map(([name]) => name)).size, 'no name set twice').toBe(source.theme.length);
  expect(Object.fromEntries(source.theme)).toEqual(Object.fromEntries(expected));
  for (const [name, value] of Object.entries(fence.colours)) {
    if (name === 'disabled') expect(value).toBe(DISABLED_INK);
    else if (name === 'graytext') expect(value).toBe('GrayText');
    else expect(signal(value), `${name}: ${value} is a Signal token`).toBe(true);
    expect((GRAPHICS_ONLY_COLOURS as readonly string[]).includes(value), `${name}: ${value} is graphics-only`).toBe(false);
  }
  for (const token of Object.values(fence.type)) expect(sizeOf(token).tracking, `${token}'s tracking`).toBe('0');
  for (const token of [...Object.values(fence.radius), fence.spacing]) expect(signal(token), token).toBe(true);

  // Compiled by Tailwind: no automatic source detection, exactly the listed sources.
  const compiler = await compileFence(raw);
  expect(compiler.root).toBe('none');
  expect(compiler.sources.map((s) => s.pattern)).toEqual([...fence.sources]);
  const colours = Object.keys(fence.colours);
  const made = [
    // GrayText only under forced colours (the guard below refuses it anywhere else).
    ...colours.flatMap((name) => ['text', 'bg', 'border', 'outline'].map((kind) => `tw:${name === 'graytext' ? 'forced-colors:' : ''}${kind}-${name}`)),
    ...Object.keys(fence.type).map((name) => `tw:text-${name}`),
    ...Object.keys(fence.radius).map((name) => `tw:rounded-${name}`),
    'tw:flex',
    'tw:px-3',
    'tw:hover:bg-accent',
    'tw:focus-visible:outline-primary',
    'tw:disabled:text-disabled',
    'tw:forced-colors:disabled:text-graytext',
  ];
  // A palette colour, a removed size, radius or shadow, a graphics-only colour and an unprefixed class make nothing.
  const nothing = ['tw:text-red-600', 'tw:bg-zinc-100', 'tw:bg-white', 'tw:text-black', 'tw:text-ok', 'tw:text-base', 'tw:text-lg', 'tw:rounded-2xl', 'tw:shadow-xs', 'tw:shadow-sm', 'tw:inset-shadow-sm', 'tw:drop-shadow-md', 'tw:text-shadow-lg', 'flex', 'bg-muted', 'px-3'];
  const css = compiler.build([...made, ...nothing]);
  for (const name of made) expect(generates(css, name), `${name} makes a rule`).toBe(true);
  for (const name of nothing) expect(generates(css, name), `${name} makes nothing`).toBe(false);
  expect(fenceProblems(css)).toEqual([]);

  // The guard itself: each of these, as Tailwind could write it, is caught.
  const caught: Record<string, string> = {
    'a token on :root': ':root { --tw-x: 1px; }',
    'a theme variable emitted': '.tw\\:x { --color-muted: var(--bg-subtle); }',
    'preflight': '*, ::before, ::after { box-sizing: border-box; margin: 0; }',
    'a body rule': 'body { line-height: inherit; }',
    'an unprefixed class': '.flex { display: flex; }',
    'a literal colour': '.tw\\:x { color: oklch(57.7% 0.245 27.325); }',
    'a box-shadow colour': '.tw\\:x { box-shadow: 0 1px 2px rgb(0 0 0 / 0.05); }',
    'a colour that is no Signal token': '.tw\\:x { background-color: var(--color-red-600); }',
    'GrayText outside forced colours': '.tw\\:x:disabled { color: GrayText; }',
    'a graphics-only colour as text': '.tw\\:x { color: var(--ok); }',
  };
  for (const [label, sample] of Object.entries(caught)) expect(fenceProblems(sample), label).not.toEqual([]);
  expect(fenceProblems('@media (forced-colors: active) { .tw\\:x:disabled { color: GrayText; } }')).toEqual([]);
  expect(fenceProblems('@layer properties { @supports (x: y) { *, ::before, ::after, ::backdrop { --tw-border-style: solid; } } }')).toEqual([]);

  // Only the agent panel imports it (no other module and no other stylesheet does), and the renderer's Vite
  // config builds it.
  const name = path.basename(fence.stylesheet);
  const importers = RENDERER_SOURCES.filter((file) => !file.includes('__tests__') && strippedSource(file).includes(name));
  expect(importers).toEqual([fence.importedBy]);
  expect(strippedSource(fence.importedBy)).toContain(`import './${name}';`);
  // The result cards' module is still loaded on demand: the chrome imports it only with `import()`, never statically.
  const surfaceModule = path.basename(fence.lazy).replace(/\.tsx$/, '');
  const loaders = RENDERER_SOURCES.filter((file) => /\.tsx?$/.test(file) && !file.includes('__tests__') && file !== fence.lazy && strippedSource(file).includes(surfaceModule));
  expect(loaders.length).toBeGreaterThan(0);
  for (const file of loaders) {
    expect(strippedSource(file), `${file} imports the surface module statically`).not.toMatch(new RegExp(`(?:^|\\n)\\s*import\\s[^;]*['"][./]*${surfaceModule}['"]`));
    expect(strippedSource(file), `${file} loads the surface module on demand`).toMatch(new RegExp(`lazy\\(\\s*\\(\\)\\s*=>\\s*import\\(\\s*'\\./${surfaceModule}'\\s*\\)\\s*\\)`));
  }
  // Every source Tailwind scans is there (a folder or the module).
  for (const pattern of fence.sources) expect(existsSync(path.resolve(FENCE_BASE, pattern)), pattern).toBe(true);
  const vite = readFileSync(fileURLToPath(new URL('../../vite.renderer.config.ts', import.meta.url)), 'utf8');
  expect(vite).toContain("import tailwindcss from '@tailwindcss/vite';");
  expect(vite).toMatch(/plugins: \[react\(\), tailwindcss\(\)\]/);
});

/**
 * What breaks the fence in Tailwind's output `css`: a custom property on the root or the host, or one that is not
 * Tailwind's own `--tw-*` (a theme variable emitted); a rule for anything but a prefixed class, but Tailwind's
 * `@layer properties` fallback for its own properties (so no preflight); a literal colour; a colour that is not a
 * Signal token or DISABLED_INK; `GrayText` outside forced colours.
 */
function fenceProblems(css: string): string[] {
  const problems: string[] = [];
  const prefixed = new RegExp(`^\\.${TAILWIND_FENCE.prefix}\\\\:`);
  for (const d of parse(css).declarations) {
    const label = `${d.context.join(' > ')} { ${d.property}: ${d.value} }`;
    const selectors = d.context.filter((level) => !level.startsWith('@')).flatMap((level) => splitSelectors(level).map((s) => s.trim()));
    if (d.context.some((level) => !level.startsWith('@') && (onRoot(level) || /:host/.test(level)))) problems.push(`${label}: on the root`);
    if (d.property.startsWith('--') && !d.property.startsWith('--tw-')) problems.push(`${label}: a custom property that is not Tailwind's own`);
    const fallback = d.context.includes('@layer properties') && d.property.startsWith('--tw-');
    if (!fallback && d.context.every((level) => level.startsWith('@')) && !d.context.some((level) => level.startsWith('@property'))) problems.push(`${label}: no selector`);
    for (const selector of selectors) if (!fallback && !prefixed.test(selector)) problems.push(`${label}: ${selector} is not a prefixed class`);
    if (COLOUR_LITERAL.test(d.value)) problems.push(`${label}: a literal colour`);
    if (TEXT_COLOUR_PROPERTIES.has(d.property.toLowerCase()) && GRAPHICS_ONLY_COLOURS.some((name) => new RegExp(`var\\(\\s*${name}(?![\\w-])`).test(d.value))) problems.push(`${label}: a graphics-only colour as text`);
    if (GENERATED_COLOUR_PROPERTY.test(d.property) || d.property === 'box-shadow') {
      const forced = d.context.some((level) => FORCED_COLOURS_MEDIA.test(level));
      const token = /^var\((--[\w-]+)\)$/.exec(d.value)?.[1];
      const ok = (token !== undefined && SIGNAL_NAMES.has(token)) || d.value === DISABLED_INK || ['transparent', 'currentcolor', 'inherit'].includes(d.value.toLowerCase()) || (forced && d.value === 'GrayText');
      if (!ok) problems.push(`${label}: not a Signal token`);
    }
  }
  return problems;
}

/** The string literals of a script (comments stripped): where its class strings are. */
const stringLiterals = (name: string, text: string) => [...stripSourceComments(name, text).matchAll(/'([^'\\\n]*)'|"([^"\\\n]*)"|`([^`$\\]*)`/g)].map((m) => m[1] ?? m[2] ?? m[3] ?? '');

/** The prefixed utilities of a script's class strings (`tw:…` words in its string literals). */
const utilitiesIn = (name: string, text: string) => [...new Set(stringLiterals(name, text).flatMap((literal) => literal.split(/\s+/)).filter((word) => word.startsWith(`${TAILWIND_FENCE.prefix}:`)))];

/** Tailwind's palette colours, white and black (`red-600`, `bg-white`): never in a vendored class string. */
const PALETTE = /(?:^|[:-])(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}(?:\/\d+)?$|-(?:white|black)(?:\/\d+)?$/;

/**
 * What breaks the fence in a vendored file or the surface module, from its text alone: a class string mixing
 * prefixed and unprefixed words, or a `className` literal with an unprefixed word; an arbitrary value or variant, a
 * palette colour; a utility that truncates, clips or transforms text, a ring, a shadow, `outline-none` or an
 * opacity; a `style` prop or `dangerouslySetInnerHTML`; a `<button>` outside the vendored `Button`; and, for a
 * control, a missing focus outline, border or disabled ink.
 */
function classStringProblems(name: string, text: string, control: boolean, vendored = true): string[] {
  const problems: string[] = [];
  const prefix = `${TAILWIND_FENCE.prefix}:`;
  const code = stripSourceComments(name, text);
  for (const literal of stringLiterals(name, text)) {
    const words = literal.split(/\s+/).filter(Boolean);
    if (words.some((word) => word.startsWith(prefix)) && !words.every((word) => word.startsWith(prefix))) problems.push(`${name}: '${literal}' mixes unprefixed words into a class string`);
  }
  // A vendored component draws only Tailwind's utilities; the panel's own components keep frost's classes too.
  if (vendored) {
    for (const [, literal] of code.matchAll(/className=(?:"([^"]*)"|\{\s*'([^']*)'\s*\})/g)) {
      for (const word of (literal ?? '').split(/\s+/).filter(Boolean)) if (!word.startsWith(prefix)) problems.push(`${name}: className '${word}' has no prefix`);
    }
  }
  const utilities = utilitiesIn(name, text);
  for (const utility of utilities) {
    if (/[[(]/.test(utility)) problems.push(`${name}: ${utility} is an arbitrary value or variant`);
    if (PALETTE.test(utility)) problems.push(`${name}: ${utility} is a palette colour`);
    if (VENDORED_CONTROL_STATES.unclipped.test(utility)) problems.push(`${name}: ${utility} truncates, clips or transforms text`);
    if (VENDORED_CONTROL_STATES.refused.test(utility)) problems.push(`${name}: ${utility} is a ring, a shadow, a hidden outline or an opacity`);
  }
  // Outside string literals: a prop type may name them to leave them out (`Omit<…, 'style'>`).
  if (/\bstyle\s*[=:]|dangerouslySetInnerHTML|innerHTML/.test(code.replace(/'[^'\n]*'|"[^"\n]*"/g, "''"))) problems.push(`${name}: a style prop or HTML injection`);
  if (vendored && !name.endsWith('/ui/button.tsx') && /<button\b/.test(code)) problems.push(`${name}: a <button> outside the vendored Button`);
  if (control) {
    for (const wanted of [...VENDORED_CONTROL_STATES.focus, VENDORED_CONTROL_STATES.edge, ...VENDORED_CONTROL_STATES.disabled]) {
      if (!utilities.includes(wanted)) problems.push(`${name}: a control without ${wanted}`);
    }
  }
  return problems;
}

test('tailwind-stays-fenced (vendored components and the agent panel)', async () => {
  // The guard itself: each of these is caught.
  const caught: Record<string, [string, boolean]> = {
    'an unprefixed word in a class string': ["const a = 'tw:flex gap-2';", false],
    'an unprefixed className': ['<div className="flex" />', false],
    'an arbitrary colour': ["const a = 'tw:text-[#f00]';", false],
    'an arbitrary variable': ["const a = 'tw:bg-(--ok)';", false],
    'a palette colour': ["const a = 'tw:text-red-600';", false],
    'white': ["const a = 'tw:hover:bg-white';", false],
    'truncate': ["const a = 'tw:truncate';", false],
    'a line clamp': ["const a = 'tw:line-clamp-1';", false],
    'nowrap': ["const a = 'tw:whitespace-nowrap';", false],
    'uppercase': ["const a = 'tw:uppercase';", false],
    'a hidden overflow': ["const a = 'tw:overflow-hidden';", false],
    'a focus ring': ["const a = 'tw:focus-visible:ring-2';", false],
    'a shadow': ["const a = 'tw:shadow-xs';", false],
    'a disabled fade': ["const a = 'tw:disabled:opacity-50';", false],
    'outline-none': ["const a = 'tw:outline-none';", false],
    'a style prop': ['<div style={{ color: "red" }} />', false],
    'HTML injection': ['<div dangerouslySetInnerHTML={{ __html: x }} />', false],
    'a style object': ["const props = { style: { color: 'red' } };", false],
    'a raw button': ['<button type="button" />', false],
    'a control without its states': ["const a = 'tw:border';", true],
  };
  for (const [label, [text, control]] of Object.entries(caught)) expect(classStringProblems('components/x.tsx', text, control), label).not.toEqual([]);
  const states = [...VENDORED_CONTROL_STATES.focus, VENDORED_CONTROL_STATES.edge, ...VENDORED_CONTROL_STATES.disabled].join(' ');
  expect(classStringProblems('components/x.tsx', `type P = Omit<Props, 'style' | 'dangerouslySetInnerHTML'>; const a = '${states} tw:wrap-break-word'; const v = 'outline';`, true)).toEqual([]);

  // Every vendored file is listed, and each header names its upstream and says what frost changed.
  const entries: readonly VendoredComponent[] = VENDORED_COMPONENTS;
  const vendored = RENDERER_FILES.filter((file) => TAILWIND_FENCE.vendored.some((folder) => file.startsWith(folder)) && /\.tsx?$/.test(file));
  expect(vendored).toEqual(entries.map((entry) => entry.file).sort());
  for (const entry of entries) {
    const header = /^(?:\/\/.*\n)+/.exec(read(entry.file))?.[0] ?? '';
    for (const part of [entry.repository, entry.path, entry.commit, `${entry.licence} License`, 'Changed for frost']) expect(header, `${entry.file}'s header names ${part}`).toContain(part);
  }

  // Their class strings and the agent panel's components', and what Tailwind makes of them. The panel's own
  // components are not vendored: they may draw a frost `<button>`, but their utilities follow the same rules.
  const components = RENDERER_FILES.filter((file) => file.startsWith(TAILWIND_FENCE.components) && /\.tsx?$/.test(file) && !file.includes('__tests__'));
  expect(components).toContain(TAILWIND_FENCE.importedBy);
  expect(components).toContain(TAILWIND_FENCE.lazy);
  const scanned = [...entries.map((entry) => ({ file: entry.file, control: entry.control, vendored: true })), ...components.map((file) => ({ file, control: false, vendored: false }))];
  const problems = scanned.flatMap((entry) => classStringProblems(entry.file, read(entry.file), entry.control, entry.vendored));
  expect(problems).toEqual([]);
  const utilities = [...new Set(scanned.flatMap((entry) => utilitiesIn(entry.file, read(entry.file))))];
  expect(utilities.length).toBeGreaterThan(0);
  const css = (await compileFence(read(TAILWIND_FENCE.stylesheet))).build(utilities);
  expect(utilities.filter((utility) => !generates(css, utility)), 'utilities that make no rule').toEqual([]);
  expect(fenceProblems(css)).toEqual([]);
});

// ---- Base UI under the CSP (BASE_UI_ALLOWED_IMPORTS; agent-panel.feature.md, agent-trace-folds-under-csp)
test('base-ui-imports-are-the-csp-safe-parts', () => {
  const allowed: readonly string[] = BASE_UI_ALLOWED_IMPORTS;
  const imports = RENDERER_FILES.filter((file) => /\.tsx?$/.test(file) && !file.includes('__tests__')).flatMap((file) =>
    // `from '…'`, a bare `import '…'`, and `import('…')`.
    [...read(file).matchAll(/(?:from|import)\s*\(?\s*['"](@base-ui\/[^'"]*)['"]/g)].map((match) => ({ file, from: match[1] ?? '' })),
  );
  // The panel does use Base UI, so the scan cannot pass by finding nothing.
  expect(imports.length).toBeGreaterThan(0);
  expect(imports.filter((entry) => !allowed.includes(entry.from))).toEqual([]);
});
