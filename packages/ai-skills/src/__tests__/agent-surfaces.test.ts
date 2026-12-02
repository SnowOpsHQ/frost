// Spec: specs/agent-surfaces.schema.ts (ShowSurfaceInputSchema, AgentSurfaceViewSchema), specs/agent-surfaces.spec.ts
// (AGENT_SURFACE_LIMITS, SURFACE_KEY_PATTERN, isSuggestionLabel, SURFACE_FIXTURE_INPUT, surfaceFixtureView)
// Acceptance: specs/agent-surfaces.feature.md (Scenarios: schemas)
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { AGENT_SURFACE_LIMITS as L, isSuggestionLabel, SURFACE_FIXTURE_INPUT, surfaceFixtureView, type AgentSurfaceView } from '@app/specs/agent-surfaces.spec';
import { AgentSurfaceViewSchema, ShowSurfaceInputSchema } from '@app/specs/agent-surfaces.schema';
import { AGENT_TOOLS, isGrantable, toolRisk } from '@app/specs/agent-tools.spec';
import { getToolDefinition, showSurfaceTool } from '../index';

type Json = Record<string, unknown>;

/** The fixture, as fresh plain data (so a test may change it). */
const fixture = (): { components: Json[]; data: Json } => JSON.parse(JSON.stringify(SURFACE_FIXTURE_INPUT)) as { components: Json[]; data: Json };
const accepts = (input: unknown) => ShowSurfaceInputSchema.safeParse(input).success;
/** A surface of the root and `children`. */
const surface = (children: Json[], data?: Json) => ({ components: [{ id: 'root', component: 'Column', children: children.map((child) => child['id']) }, ...children], ...(data === undefined ? {} : { data }) });
const tile = (id: string, extra: Json = {}): Json => ({ id, component: 'MetricTile', label: 'Score', value: '72', ...extra });
const suggestion = (id: string, label: string): Json => ({ id, component: 'Suggestion', label });

describe('show_surface input schema', () => {
  test('refused-by-the-schema: the fixtures parse', () => {
    expect(accepts(SURFACE_FIXTURE_INPUT)).toBe(true);
    expect(ShowSurfaceInputSchema.parse(SURFACE_FIXTURE_INPUT)).toStrictEqual(fixture());
    expect(AgentSurfaceViewSchema.safeParse(surfaceFixtureView('call_1')).success).toBe(true);
  });

  test('refused-by-the-schema: each component accepts its fields and refuses an unknown key', () => {
    expect(accepts(surface([tile('a', { caption: 'out of 100', tone: 'good' })]))).toBe(true);
    expect(accepts(surface([tile('a', { caption: { '@path': '/c' } })], { c: 'x' }))).toBe(true);
    expect(accepts(surface([{ id: 'list', component: 'IssueList', heading: 'Fix first', issues: [{ severity: 'error', title: 'T', detail: 'D' }] }]))).toBe(true);
    expect(accepts(surface([{ id: 'list', component: 'IssueList', issues: { '@path': '/i' } }], { i: [{ severity: 'notice', title: 'T' }] }))).toBe(true);
    expect(accepts(surface([suggestion('s', 'Explain this')]))).toBe(true);

    expect(accepts({ ...fixture(), extra: 1 })).toBe(false);
    expect(accepts(surface([tile('a', { weight: 1 })]))).toBe(false);
    expect(accepts(surface([tile('a', { tone: 'red' })]))).toBe(false);
    expect(accepts(surface([{ id: 'list', component: 'IssueList', issues: [{ severity: 'error', title: 'T', link: 'https://example.com/' }] }]))).toBe(false);
    expect(accepts(surface([{ id: 'list', component: 'IssueList', issues: [{ severity: 'fatal', title: 'T' }] }]))).toBe(false);
    expect(accepts(surface([suggestion('s', 'Go'), { ...suggestion('t', 'Go on'), action: { event: 'x' } }]))).toBe(false);
    const root = fixture();
    root.components[0] = { ...root.components[0], weight: 1 };
    expect(accepts(root)).toBe(false);
    // A component frost does not draw, and a function call.
    expect(accepts(surface([{ id: 'img', component: 'Image', url: 'https://example.com/a.png' }]))).toBe(false);
    expect(accepts(surface([{ id: 'txt', component: 'Text', text: 'hello' }]))).toBe(false);
    expect(accepts(surface([tile('a', { value: { '@call': 'formatNumber', args: { value: 72 } } })]))).toBe(false);
    expect(accepts(surface([tile('a', { value: { '@path': '/v', '@call': 'x' } })], { v: '1' }))).toBe(false);
  });

  test('refused-by-the-schema: suggestions, components and size are bounded', () => {
    const four = [1, 2, 3, 4].map((n) => suggestion(`s${n}`, `Ask ${n}`));
    expect(accepts(surface(four))).toBe(true);
    expect(accepts(surface([...four, suggestion('s5', 'Ask 5')]))).toBe(false);
    const tiles = (count: number) => Array.from({ length: count }, (_, n) => tile(`t${n}`));
    expect(accepts(surface(tiles(L.maxComponents - 1)))).toBe(true);
    expect(accepts(surface(tiles(L.maxComponents)))).toBe(false);
    // The whole input, as JSON text: exactly `maxChars` passes, one more is refused.
    const sized = (chars: number) => {
      const data: Json = {};
      const input = surface([tile('a')], data);
      for (let n = 0; JSON.stringify(input).length < chars; n += 1) data[`p${n}`] = 'x'.repeat(L.maxTextChars);
      // Trim the last values back to exactly `chars`.
      const keys = Object.keys(data);
      for (let k = keys.length - 1; k >= 0 && JSON.stringify(input).length > chars; k -= 1) {
        const value = data[keys[k]!] as string;
        data[keys[k]!] = value.slice(0, Math.max(0, value.length - (JSON.stringify(input).length - chars)));
      }
      return input;
    };
    const atMax = sized(L.maxChars);
    expect(JSON.stringify(atMax).length).toBe(L.maxChars);
    expect(accepts(atMax)).toBe(true);
    const over = sized(L.maxChars + 1);
    expect(JSON.stringify(over).length).toBe(L.maxChars + 1);
    expect(accepts(over)).toBe(false);
  });

  test('refused-by-the-schema: labels are literal, safe and unpadded', () => {
    for (const label of ['Explain the title issue', 'a', 'x'.repeat(L.maxLabelChars), 'Why is the score 72?', 'Résumé the <title>']) {
      expect(accepts(surface([suggestion('s', label)])), label).toBe(true);
    }
    for (const label of ['', ' ', ' Explain', 'Explain ', 'Explain  this', 'Explain\tthis', 'Explain\nthis', 'Explain‮this', 'Explain​this', '﻿Explain', 'x'.repeat(L.maxLabelChars + 1)]) {
      expect(accepts(surface([suggestion('s', label)])), JSON.stringify(label)).toBe(false);
    }
    // A binding in a label.
    expect(accepts(surface([suggestion('s', { '@path': '/label' } as never)], { label: 'Explain' }))).toBe(false);
  });

  test('refused-by-the-schema: ids, keys and paths', () => {
    for (const key of ['a/b', 'a~0', 'a b', 'a.b', '', 'x'.repeat(L.maxKeyChars + 1), 'é']) {
      expect(accepts(surface([tile(key)])), `id ${JSON.stringify(key)}`).toBe(false);
      expect(accepts(surface([tile('a')], { [key]: 'x' })), `key ${JSON.stringify(key)}`).toBe(false);
    }
    expect(accepts(surface([tile('x'.repeat(L.maxKeyChars))], { ['y'.repeat(L.maxKeyChars)]: 'x' }))).toBe(true);
    // A nested path, and paths that are not "/" and one key.
    for (const path of ['/issues/0', '/a/b', 'score', '/', '//a', '/a~1b', '#/a', '/a/']) {
      expect(accepts(surface([tile('a', { value: { '@path': path } })], { a: '1' })), path).toBe(false);
    }
    // The reserved keys, as ids, data keys (an own key, as JSON text makes it) and paths.
    for (const reserved of ['__proto__', 'constructor', 'prototype']) {
      expect(accepts(surface([tile(reserved)])), `id ${reserved}`).toBe(false);
      expect(accepts(JSON.parse(`{"components":[{"id":"root","component":"Column","children":["a"]},{"id":"a","component":"MetricTile","label":"L","value":"V"}],"data":{"${reserved}":"x"}}`)), `key ${reserved}`).toBe(false);
      expect(accepts(surface([tile('a', { value: { '@path': `/${reserved}` } })])), `path ${reserved}`).toBe(false);
    }
  });

  test('refused-by-the-schema: no empty card and no blank text', () => {
    expect(accepts({ components: [{ id: 'root', component: 'Column', children: [] }] })).toBe(false);
    expect(accepts({ components: [] })).toBe(false);
    expect(accepts({})).toBe(false);
    for (const blank of ['', ' ', '   ']) {
      expect(accepts(surface([tile('a', { label: blank })])), JSON.stringify(blank)).toBe(false);
      expect(accepts(surface([tile('a', { caption: blank })]))).toBe(false);
      expect(accepts(surface([{ id: 'list', component: 'IssueList', heading: blank, issues: [{ severity: 'error', title: 'T' }] }]))).toBe(false);
      expect(accepts(surface([{ id: 'list', component: 'IssueList', issues: [{ severity: 'error', title: blank }] }]))).toBe(false);
    }
    expect(accepts(surface([{ id: 'list', component: 'IssueList', issues: [] }]))).toBe(false);
    // Unsafe or over-long shown text.
    expect(accepts(surface([tile('a', { label: 'Score‮' })]))).toBe(false);
    expect(accepts(surface([tile('a', { label: 'x'.repeat(L.maxTextChars + 1) })]))).toBe(false);
    expect(accepts(surface([tile('a')], { v: 'x\u0007' }))).toBe(false);
    expect(accepts(surface([tile('a')], { v: 'x'.repeat(L.maxTextChars + 1) }))).toBe(false);
    // Data holds text, finite numbers and lists of issues only.
    for (const value of [true, null, { a: 1 }, ['x'], [{ severity: 'error', title: 'T', extra: 1 }]]) expect(accepts(surface([tile('a')], { v: value })), JSON.stringify(value)).toBe(false);
    expect(accepts(surface([tile('a')], { v: Number.POSITIVE_INFINITY }))).toBe(false);
    expect(accepts(surface([tile('a')], { v: Array.from({ length: L.maxIssues + 1 }, () => ({ severity: 'notice', title: 'T' })) }))).toBe(false);
  });

  test('refused-by-the-schema: the JSON Schema has no $ref', () => {
    const schema = JSON.stringify(z.toJSONSchema(ShowSurfaceInputSchema, { target: 'draft-7', io: 'input' }));
    expect(schema).not.toContain('$ref');
    expect(schema).not.toContain('$defs');
    expect(schema).not.toContain('definitions');
  });

  test('label-is-what-is-sent: isSuggestionLabel holds for exactly the labels the schema admits', () => {
    const labels = ['Explain', 'x'.repeat(L.maxLabelChars), 'x'.repeat(L.maxLabelChars + 1), '', ' a', 'a ', 'a  b', 'a b', 'a b', 'a‮b', 'a\u0000', 'Show every warning on this page', ' a'];
    for (const label of labels) expect(accepts(surface([suggestion('s', label)])), JSON.stringify(label)).toBe(isSuggestionLabel(label));
    // An 80-character label is admitted whole.
    const long = `${'Explain '.repeat(9)}the title`.slice(0, L.maxLabelChars).replace(/ $/, 'x');
    expect(long.length).toBe(L.maxLabelChars);
    const parsed = ShowSurfaceInputSchema.parse(surface([suggestion('s', long)]));
    expect(parsed.components[1]).toStrictEqual({ id: 's', component: 'Suggestion', label: long });
  });
});

describe('resolved view schema', () => {
  const view = (items: unknown[]): unknown => ({ surfaceId: 'call_1', items });
  const accepted = (value: unknown) => AgentSurfaceViewSchema.safeParse(value).success;

  test('view-is-bounded: a view over maxViewChars is refused', () => {
    const issues = Array.from({ length: L.maxIssues }, () => ({ severity: 'warning', title: 'x'.repeat(L.maxTextChars), detail: 'y'.repeat(L.maxTextChars) }));
    const lists = (count: number) => Array.from({ length: count }, (_, n) => ({ kind: 'issues', id: `l${n}`, heading: null, issues }));
    expect(JSON.stringify(view(lists(1))).length).toBeLessThan(L.maxViewChars);
    expect(accepted(view(lists(1)))).toBe(true);
    expect(JSON.stringify(view(lists(2))).length).toBeGreaterThan(L.maxViewChars);
    expect(accepted(view(lists(2)))).toBe(false);
  });

  test('view-is-bounded: the view holds safe, literal text only', () => {
    const fixtureView = surfaceFixtureView('call_1') as AgentSurfaceView;
    expect(AgentSurfaceViewSchema.parse(fixtureView)).toStrictEqual(fixtureView);
    expect(accepted(view([]))).toBe(false);
    expect(accepted({ ...fixtureView, extra: 1 })).toBe(false);
    expect(accepted({ ...fixtureView, surfaceId: 'call 1' })).toBe(false);
    expect(accepted(view([{ kind: 'metric', id: 'a', label: 'L', value: '', caption: null, tone: 'good' }]))).toBe(false);
    expect(accepted(view([{ kind: 'metric', id: 'a', label: 'L', value: 'V', caption: null, tone: 'good', html: '<b>' }]))).toBe(false);
    expect(accepted(view([{ kind: 'metric', id: 'a', label: 'L', value: { '@path': '/v' }, caption: null, tone: 'good' }]))).toBe(false);
    expect(accepted(view([{ kind: 'suggestion', id: 'a', label: ' padded' }]))).toBe(false);
    expect(accepted(view([{ kind: 'suggestion', id: 'a', label: 'Go' }, { kind: 'suggestion', id: 'a', label: 'Go on' }]))).toBe(false);
    expect(accepted(view([1, 2, 3, 4, 5].map((n) => ({ kind: 'suggestion', id: `s${n}`, label: `Ask ${n}` }))))).toBe(false);
    expect(accepted(view([{ kind: 'issues', id: 'a', heading: null, issues: [] }]))).toBe(false);
    expect(accepted(view([{ kind: 'issues', id: 'a', heading: null, issues: [{ severity: 'error', title: 'T⁦', detail: null }] }]))).toBe(false);
    expect(accepted(view(Array.from({ length: L.maxComponents }, (_, n) => ({ kind: 'metric', id: `m${n}`, label: 'L', value: 'V', caption: null, tone: 'neutral' }))))).toBe(false);
  });
});

describe('the show_surface tool', () => {
  test('show-surface-is-a-read-tool-with-the-strict-schema', () => {
    expect(AGENT_TOOLS.show_surface).toStrictEqual({ name: 'show_surface', risk: 'read', grantable: true, label: 'Show a result card' });
    expect(toolRisk('show_surface')).toBe('read');
    expect(isGrantable('show_surface')).toBe(true);
    expect(getToolDefinition('show_surface')).toBe(showSurfaceTool);
    expect(showSurfaceTool.inputSchema).toBe(ShowSurfaceInputSchema);
  });

  test('show-surface-description-states-the-limits', () => {
    const description = showSurfaceTool.description;
    // The JSON Schema cannot say the whole input's bound, so the description says every limit.
    for (const limit of [L.maxComponents, L.maxSuggestions, L.maxIssues, L.maxTextChars, L.maxLabelChars, L.maxKeyChars, L.maxChars, L.maxSurfacesPerTurn]) expect(description).toContain(String(limit));
    expect(description).toContain("sends its label as the user's next message, exactly as written, and nothing else");
    expect(description).toContain('"root"');
    expect(description).toContain('{"@path": "/key"}');
    expect(description).not.toContain('\n');
  });
});
