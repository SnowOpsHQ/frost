// Spec: specs/agent-surfaces.spec.ts, specs/agent-surfaces.schema.ts
// Acceptance: specs/agent-surfaces.feature.md (main's check and compact A2UI expansion).
import { describe, expect, test } from 'vitest';
import { AGENT_SURFACE_LIMITS as L, SURFACE_FIXTURE_INPUT, surfaceFixtureView } from '@app/specs/agent-surfaces.spec';
import { AgentSurfaceViewSchema, ShowSurfaceInputSchema } from '@app/specs/agent-surfaces.schema';
import { checkSurface, expandSurface } from '../surface-check';
import { ACCEPTED_SURFACES, largestSurfaceInput } from './surface-cases';

describe("main's surface check", () => {
  test('fixture-resolves', () => {
    for (const id of ['call_1', 'toolu_01ABC']) expect(checkSurface(id, SURFACE_FIXTURE_INPUT)).toStrictEqual({ ok: true, surface: surfaceFixtureView(id) });
  });

  test('one-level-only: main supplies the A2UI root, IDs and references in order', () => {
    const input = { items: [{ suggest: 'Go' }, { label: 'Score', value: '-0.5' }, { issues: [{ severity: 'notice', title: 'T' }] }, { suggest: 'Go' }] };
    const parsed = ShowSurfaceInputSchema.parse(input);
    expect(expandSurface(parsed)).toStrictEqual({
      components: [
        { component: 'Column', id: 'root', children: ['c0', 'c1', 'c2', 'c3'] },
        { component: 'Suggestion', id: 'c0', label: 'Go' },
        { component: 'MetricTile', id: 'c1', label: 'Score', value: '-0.5' },
        { component: 'IssueList', id: 'c2', issues: [{ severity: 'notice', title: 'T' }] },
        { component: 'Suggestion', id: 'c3', label: 'Go' },
      ],
    });
    expect(parsed).toStrictEqual(input);
    expect(checkSurface('call_2', input)).toStrictEqual({
      ok: true,
      surface: {
        surfaceId: 'call_2',
        items: [
          { kind: 'suggestion', id: 'c0', label: 'Go' },
          { kind: 'metric', id: 'c1', label: 'Score', value: '-0.5', caption: null, tone: 'neutral' },
          { kind: 'issues', id: 'c2', heading: null, issues: [{ severity: 'notice', title: 'T', detail: null }] },
          { kind: 'suggestion', id: 'c3', label: 'Go' },
        ],
      },
    });
  });

  test('refused-by-the-check: rejects overrides, invalid inputs and invalid call IDs without throwing', () => {
    const tile = { label: 'L', value: 'V' };
    const cyclic: unknown[] = [];
    cyclic.push(cyclic);
    const throwing = { get items(): never { throw new Error('boom'); } };
    const proxy = new Proxy({}, { ownKeys: () => { throw new Error('boom'); } });
    for (const input of [
      undefined, null, 42, 'surface', [], {}, { items: 'x' }, { items: cyclic }, throwing, proxy,
      { items: [{ ...tile, id: 'root' }] }, { items: [{ ...tile, component: 'Image' }] }, { items: [{ ...tile, value: { '@path': '/v' } }] },
      { items: [{ ...tile, value: { '@call': 'formatNumber', args: { value: 72 } } }] }, { items: [{ suggest: 'Go', action: {} }] },
      { components: [{ id: 'root', component: 'Column', children: ['ghost'] }] },
    ]) expect(checkSurface('call_1', input)).toMatchObject({ ok: false, reason: expect.any(String) });
    for (const id of ['call 1', '']) expect(checkSurface(id, SURFACE_FIXTURE_INPUT).ok).toBe(false);
  });

  test('view-is-bounded: maxChars covers compact arguments, maxViewChars covers the view', () => {
    const largest = largestSurfaceInput();
    expect(JSON.stringify(largest)).toHaveLength(L.maxChars);
    expect(JSON.stringify(expandSurface(ShowSurfaceInputSchema.parse(largest))).length).toBeGreaterThan(L.maxChars);
    largest.items[0]!.caption += 'x';
    expect(JSON.stringify(largest)).toHaveLength(L.maxChars + 1);
    expect(checkSurface('call_1', largest).ok).toBe(false);
    for (const [name, input] of ACCEPTED_SURFACES) {
      const check = checkSurface('call_1', input);
      expect(check.ok, name).toBe(true);
      if (!check.ok) continue;
      expect(AgentSurfaceViewSchema.parse(check.surface), name).toStrictEqual(check.surface);
      expect(JSON.stringify(check.surface).length, name).toBeLessThanOrEqual(L.maxViewChars);
    }
  });

  test('view-is-bounded: a fresh copy with inert text', () => {
    const issue = { severity: 'notice', title: '<b>bold</b>' };
    const check = checkSurface('call_1', { items: [{ issues: [issue] }] });
    if (!check.ok) throw new Error(check.reason);
    const list = check.surface.items[0];
    if (list?.kind !== 'issues') throw new Error('not an issue list');
    expect(list.issues[0]).not.toBe(issue);
    expect(list.issues[0]?.title).toBe(issue.title);
  });
});
