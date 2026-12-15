// Spec: specs/agent-surfaces.schema.ts (ShowSurfaceInputSchema, AgentSurfaceViewSchema), specs/agent-surfaces.spec.ts
// (AGENT_SURFACE_LIMITS, SURFACE_KEY_PATTERN, isSuggestionLabel, SURFACE_FIXTURE_INPUT, surfaceFixtureView)
// Acceptance: specs/agent-surfaces.feature.md (Scenarios: schemas)
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { AGENT_SURFACE_LIMITS as L, isSuggestionLabel, SURFACE_FIXTURE_INPUT, surfaceFixtureView, type AgentSurfaceView } from '@app/specs/agent-surfaces.spec';
import { AgentSurfaceViewSchema, ShowSurfaceInputSchema } from '@app/specs/agent-surfaces.schema';
import { AGENT_TOOLS, isGrantable, toolRisk } from '@app/specs/agent-tools.spec';
import { getToolDefinition, showSurfaceTool } from '../index';

const accepts = (input: unknown) => ShowSurfaceInputSchema.safeParse(input).success;
const tile = { label: 'Score', value: '72' };
const issue = { severity: 'error', title: 'No title' };
const suggestion = (suggest: string) => ({ suggest });

describe('show_surface input schema', () => {
  test('compact-card-input: only ordered literal items go to the model and broker', () => {
    const compact = { items: [{ ...tile, caption: 'out of 100', tone: 'good' }, { issues: [{ ...issue, detail: 'Add one.' }], heading: 'Fix first' }, { suggest: 'Explain this' }] };
    expect(ShowSurfaceInputSchema.parse(compact)).toStrictEqual(compact);
    expect(ShowSurfaceInputSchema.parse(SURFACE_FIXTURE_INPUT)).toStrictEqual(SURFACE_FIXTURE_INPUT);
    expect(AgentSurfaceViewSchema.safeParse(surfaceFixtureView('call_1')).success).toBe(true);
  });

  test('refused-by-the-schema: no graph, bindings, ambiguous shapes or extra keys', () => {
    const graph = { components: [{ id: 'root', component: 'Column', children: ['a'] }, { id: 'a', component: 'MetricTile', ...tile }] };
    expect(accepts(graph)).toBe(false);
    expect(accepts({ items: [tile], data: { score: 72 } })).toBe(false);
    expect(accepts({ items: [tile], ...graph })).toBe(false);
    for (const item of [
      {}, { label: 'Score' }, { value: '72' }, { ...tile, value: 72 }, { ...tile, tone: 'red' },
      { ...tile, id: 'c0' }, { ...tile, component: 'MetricTile' }, { ...tile, children: [] }, { ...tile, issues: [issue] },
      { ...tile, suggest: 'Go' }, { suggest: 'Go', issues: [issue] }, { suggest: 'Go', action: { event: 'x' } },
      { issues: [{ ...issue, severity: 'fatal' }] }, { issues: [{ ...issue, link: 'https://example.com/' }] },
      { issues: [['error', 'Title']] }, { issues: { '@path': '/issues' } }, { suggest: { '@path': '/label' } },
      { ...tile, value: { '@path': '/score' } }, { ...tile, value: { '@call': 'formatNumber', args: { value: 72 } } },
      JSON.parse('{"label":"Score","value":"72","__proto__":{}}'),
    ]) expect(accepts({ items: [item] }), JSON.stringify(item)).toBe(false);
  });

  test('refused-by-the-schema: suggestions, items, issues and compact JSON size are bounded', () => {
    const four = [1, 2, 3, 4].map((n) => suggestion(`Ask ${n}`));
    expect(accepts({ items: four })).toBe(true);
    expect(accepts({ items: [...four, suggestion('Ask 5')] })).toBe(false);
    expect(accepts({ items: Array(L.maxComponents - 1).fill(tile) })).toBe(true);
    expect(accepts({ items: Array(L.maxComponents).fill(tile) })).toBe(false);
    expect(accepts({ items: [{ issues: Array(L.maxIssues).fill(issue) }] })).toBe(true);
    expect(accepts({ items: [{ issues: Array(L.maxIssues + 1).fill(issue) }] })).toBe(false);
    const text = 'x'.repeat(L.maxTextChars);
    const items = Array(L.maxComponents - 1).fill({ label: text, value: text, caption: text });
    expect(JSON.stringify({ items }).length).toBeGreaterThan(L.maxChars);
    expect(accepts({ items })).toBe(false);
  });

  test('refused-by-the-schema: labels are literal, safe and unpadded', () => {
    for (const label of ['Explain the title issue', 'a', 'x'.repeat(L.maxLabelChars), 'Why is the score 72?', 'Résumé the <title>']) {
      expect(accepts({ items: [suggestion(label)] }), label).toBe(true);
    }
    for (const label of ['', ' ', ' Explain', 'Explain ', 'Explain  this', 'Explain\tthis', 'Explain\nthis', 'Explain‮this', 'Explain​this', '﻿Explain', 'x'.repeat(L.maxLabelChars + 1)]) {
      expect(accepts({ items: [suggestion(label)] }), JSON.stringify(label)).toBe(false);
    }
  });

  test('refused-by-the-schema: no empty card or list, blank, unsafe or oversized text', () => {
    for (const input of [{}, { items: [] }, { items: [{ issues: [] }] }]) expect(accepts(input)).toBe(false);
    for (const bad of ['', ' ', '   ', 'x\u0007', 'x\u202e', 'x'.repeat(L.maxTextChars + 1)]) {
      for (const item of [
        { ...tile, label: bad }, { ...tile, value: bad }, { ...tile, caption: bad }, { issues: [issue], heading: bad },
        { issues: [{ ...issue, title: bad }] }, { issues: [{ ...issue, detail: bad }] },
      ]) expect(accepts({ items: [item] }), JSON.stringify(item)).toBe(false);
    }
  });

  test('refused-by-the-schema: the JSON Schema has no $ref', () => {
    const schema = JSON.stringify(z.toJSONSchema(ShowSurfaceInputSchema, { target: 'draft-7', io: 'input' }));
    expect(schema).not.toContain('$ref');
    expect(schema).not.toContain('$defs');
    expect(schema).not.toContain('definitions');
  });

  test('label-is-what-is-sent: isSuggestionLabel holds for exactly the labels the schema admits', () => {
    const labels = ['Explain', 'x'.repeat(L.maxLabelChars), 'x'.repeat(L.maxLabelChars + 1), '', ' a', 'a ', 'a  b', 'a b', 'a b', 'a‮b', 'a\u0000', 'Show every warning on this page', ' a'];
    for (const label of labels) expect(accepts({ items: [suggestion(label)] }), JSON.stringify(label)).toBe(isSuggestionLabel(label));
    // An 80-character label is admitted whole.
    const long = `${'Explain '.repeat(9)}the title`.slice(0, L.maxLabelChars).replace(/ $/, 'x');
    expect(long.length).toBe(L.maxLabelChars);
    const parsed = ShowSurfaceInputSchema.parse({ items: [suggestion(long)] });
    expect(parsed.items[0]).toStrictEqual({ suggest: long });
  });
});

describe('resolved view schema', () => {
  const view = (items: unknown[]): unknown => ({ surfaceId: 'call_1', items });
  const accepted = (value: unknown) => AgentSurfaceViewSchema.safeParse(value).success;

  test('view-is-bounded: stored IDs keep the old key restrictions', () => {
    const withId = (id: string) => view([{ kind: 'suggestion', label: 'Next', id }]);
    expect(accepted(withId('x'.repeat(L.maxKeyChars)))).toBe(true);
    for (const id of ['__proto__', 'constructor', 'prototype', 'a/b', 'a~0', 'a b', 'a.b', '', 'x'.repeat(L.maxKeyChars + 1), 'é']) expect(accepted(withId(id)), id).toBe(false);
  });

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
    for (const limit of [L.maxComponents - 1, L.maxSuggestions, L.maxIssues, L.maxTextChars, L.maxLabelChars, L.maxChars, L.maxSurfacesPerTurn]) expect(description).toContain(String(limit));
    expect(description).toContain('suggest');
    expect(description).toContain("user's next message");
    expect(description).not.toMatch(/@path|Column|MetricTile|component|root/);
    expect(description).not.toContain('\n');
  });
});
