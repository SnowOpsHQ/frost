// Spec: specs/agent-surfaces.spec.ts (SURFACE_FIXTURE_INPUT, surfaceFixtureView, AGENT_SURFACE_LIMITS),
// specs/agent-surfaces.schema.ts (ShowSurfaceInputSchema, AgentSurfaceViewSchema)
// Acceptance: specs/agent-surfaces.feature.md (Scenarios: main's check) · plan docs/plans/agent-surfaces.md, Decisions 3, 5, 6
import { describe, expect, test } from 'vitest';
import { AGENT_SURFACE_LIMITS as L, surfaceFixtureView } from '@app/specs/agent-surfaces.spec';
import { AgentSurfaceViewSchema } from '@app/specs/agent-surfaces.schema';
import { checkSurface } from '../surface-check';
import { ACCEPTED_SURFACES, issueListOf, longIssues, suggestionOf, surfaceFixture, surfaceOf, tile, type Json } from './surface-cases';

/** The reason `input` is refused (the test fails if it is accepted). */
const refusal = (input: unknown): string => {
  const check = checkSurface('call_1', input);
  if (check.ok) throw new Error(`accepted: ${JSON.stringify(input).slice(0, 200)}`);
  expect(typeof check.reason).toBe('string');
  expect(check.reason.length).toBeGreaterThan(0);
  expect(check.reason.length).toBeLessThanOrEqual(200);
  return check.reason;
};

describe("main's surface check", () => {
  test('fixture-resolves', () => {
    expect(checkSurface('call_1', surfaceFixture())).toStrictEqual({ ok: true, surface: surfaceFixtureView('call_1') });
    expect(checkSurface('toolu_01ABC', surfaceFixture())).toStrictEqual({ ok: true, surface: surfaceFixtureView('toolu_01ABC') });
  });

  test('fixture-resolves: literals, defaults and numbers', () => {
    const check = checkSurface('call_2', surfaceOf([tile('a', { value: { '@path': '/n' } }), issueListOf('b', [{ severity: 'notice', title: 'T' }]), suggestionOf('c', 'Go on')], { n: -0.5 }));
    expect(check).toStrictEqual({
      ok: true,
      surface: {
        surfaceId: 'call_2',
        items: [
          { kind: 'metric', id: 'a', label: 'Score', value: '-0.5', caption: null, tone: 'neutral' },
          { kind: 'issues', id: 'b', heading: null, issues: [{ severity: 'notice', title: 'T', detail: null }] },
          { kind: 'suggestion', id: 'c', label: 'Go on' },
        ],
      },
    });
  });

  test('one-level-only', () => {
    const fixture = surfaceFixture;
    // No root.
    const noRoot = fixture();
    noRoot.components[0]!['id'] = 'top';
    expect(refusal(noRoot)).toMatch(/root/);
    // A root that is not a Column.
    expect(refusal({ components: [tile('root'), tile('a')] })).toMatch(/root.*Column|Column.*root/);
    // A nested Column.
    const nested = surfaceOf([{ id: 'inner', component: 'Column', children: ['a'] }, tile('a')]);
    expect(refusal(nested)).toMatch(/Column/);
    // An id used twice.
    expect(refusal(surfaceOf([tile('a'), tile('a')]))).toMatch(/"a".*twice|twice.*"a"/);
    const twoRoots = fixture();
    twoRoots.components.push({ id: 'root', component: 'Column', children: ['score'] });
    expect(refusal(twoRoots)).toMatch(/twice/);
    // A child named twice (a two-level diamond: the SDK itself lets a child have two parents).
    const diamond = fixture();
    (diamond.components[0]!['children'] as string[]).push('score');
    expect(refusal(diamond)).toMatch(/"score".*twice|twice.*"score"/);
    // An orphan.
    const orphan = fixture();
    (orphan.components[0]!['children'] as string[]).pop();
    expect(refusal(orphan)).toMatch(/"warnings"/);
    // `root` as a child.
    const loop = fixture();
    (loop.components[0]!['children'] as string[]).push('root');
    expect(refusal(loop)).toMatch(/root/);
    // A dangling child.
    const dangling = fixture();
    (dangling.components[0]!['children'] as string[]).push('ghost');
    expect(refusal(dangling)).toMatch(/"ghost"/);
  });

  test('refused-by-the-check: bindings', () => {
    // A missing binding.
    const missing = surfaceFixture();
    delete missing.data['score'];
    expect(refusal(missing)).toMatch(/\/score/);
    expect(refusal(surfaceOf([tile('a', { value: { '@path': '/v' } })]))).toMatch(/\/v/);
    // A binding to an inherited name, with no such data key.
    expect(refusal(surfaceOf([tile('a', { value: { '@path': '/toString' } })], { other: 'x' }))).toMatch(/\/toString/);
    expect(refusal(surfaceOf([tile('a', { value: { '@path': '/hasOwnProperty' } })]))).toMatch(/\/hasOwnProperty/);
    // A binding of the wrong kind: a text bound to issues, issues bound to a text or a number.
    expect(refusal(surfaceOf([tile('a', { value: { '@path': '/list' } })], { list: [{ severity: 'error', title: 'T' }] }))).toMatch(/\/list/);
    expect(refusal(surfaceOf([issueListOf('b', { '@path': '/t' })], { t: 'text' }))).toMatch(/\/t/);
    expect(refusal(surfaceOf([issueListOf('b', { '@path': '/n' })], { n: 3 }))).toMatch(/\/n/);
    // A binding that resolves to an empty or blank text.
    expect(refusal(surfaceOf([tile('a', { caption: { '@path': '/e' } })], { e: '' }))).toMatch(/\/e/);
    expect(refusal(surfaceOf([tile('a', { label: { '@path': '/b' } })], { b: '   ' }))).toMatch(/\/b/);
  });

  test('refused-by-the-check: a value the schema would stop is refused, never thrown', () => {
    const fixture = surfaceFixture;
    const unknownComponent = fixture();
    unknownComponent.components.push({ id: 'img', component: 'Image', url: 'https://example.com/a.png' });
    (unknownComponent.components[0]!['children'] as string[]).push('img');
    const unknownProperty = fixture();
    unknownProperty.components[1]!['weight'] = 1;
    const call = fixture();
    call.components[1]!['value'] = { '@call': 'formatNumber', args: { value: 72 } };
    for (const input of [unknownComponent, unknownProperty, call]) expect(refusal(input)).toMatch(/schema/);
    const cyclic: Json = { components: [] };
    cyclic['self'] = cyclic;
    const throwing = { get components(): never {
      throw new Error('boom');
    } };
    const proxy = new Proxy({}, { ownKeys: () => {
      throw new Error('boom');
    } });
    for (const input of [undefined, null, 42, 'surface', [], {}, { components: 'x' }, cyclic, throwing, proxy, Object.create({ components: surfaceFixture().components })]) {
      expect(() => checkSurface('call_1', input)).not.toThrow();
      expect(checkSurface('call_1', input).ok).toBe(false);
    }
    // A surface id that is not a call id.
    expect(checkSurface('call 1', surfaceFixture()).ok).toBe(false);
    expect(checkSurface('', surfaceFixture()).ok).toBe(false);
  });

  test('view-is-bounded', () => {
    // Two lists bound to the same data: the input fits `maxChars`, the view does not fit `maxViewChars`.
    const shared = surfaceOf([issueListOf('a', { '@path': '/issues' }), issueListOf('b', { '@path': '/issues' })], { issues: longIssues() });
    expect(JSON.stringify(shared).length).toBeLessThanOrEqual(L.maxChars);
    expect(refusal(shared)).toMatch(new RegExp(String(L.maxViewChars)));
    // Whatever the check accepts, the view schema reads back as it is.
    for (const [name, input] of ACCEPTED_SURFACES) {
      const check = checkSurface('call_1', input);
      expect(check.ok, name).toBe(true);
      if (!check.ok) continue;
      expect(AgentSurfaceViewSchema.parse(check.surface), name).toStrictEqual(check.surface);
      expect(JSON.stringify(check.surface).length, name).toBeLessThanOrEqual(L.maxViewChars);
    }
  });

  test('view-is-bounded: the view is a fresh copy that holds no input object', () => {
    const input = surfaceFixture();
    const check = checkSurface('call_1', input);
    if (!check.ok) throw new Error(check.reason);
    const issues = check.surface.items[1];
    if (issues?.kind !== 'issues') throw new Error('not an issue list');
    expect(issues.issues[0]).not.toBe((input.data['issues'] as unknown[])[0]);
    // Markup stays a string: the view is plain data.
    const markup = checkSurface('call_1', surfaceOf([tile('a', { value: { '@path': '/v' } })], { v: '<b>bold</b>' }));
    expect(markup.ok && markup.surface.items[0]).toMatchObject({ value: '<b>bold</b>' });
  });
});
