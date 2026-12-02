// Shared `show_surface` inputs for the surface tests (spec `specs/agent-surfaces.spec.ts`, plan
// `docs/plans/agent-surfaces.md`): surfaces frost accepts, built from the fixture, and helpers.
import { AGENT_SURFACE_LIMITS as L, SURFACE_FIXTURE_INPUT } from '@app/specs/agent-surfaces.spec';

export type Json = Record<string, unknown>;
export interface SurfaceInput {
  components: Json[];
  data?: Json;
}

/** The fixture, as fresh plain data (so a test may change it). */
export const surfaceFixture = (): SurfaceInput & { data: Json } => JSON.parse(JSON.stringify(SURFACE_FIXTURE_INPUT)) as SurfaceInput & { data: Json };

/** A surface of the root and `children`, in order. */
export const surfaceOf = (children: Json[], data?: Json): SurfaceInput => ({ components: [{ id: 'root', component: 'Column', children: children.map((child) => child['id']) }, ...children], ...(data === undefined ? {} : { data }) });

export const tile = (id: string, extra: Json = {}): Json => ({ id, component: 'MetricTile', label: 'Score', value: '72', ...extra });
export const suggestionOf = (id: string, label: string): Json => ({ id, component: 'Suggestion', label });
export const issueListOf = (id: string, issues: unknown, extra: Json = {}): Json => ({ id, component: 'IssueList', issues, ...extra });

/** A list of `count` issues, each title and detail at the text cap. */
export const longIssues = (count: number = L.maxIssues) => Array.from({ length: count }, (_, n) => ({ severity: 'warning', title: `${n}`.padEnd(L.maxTextChars, 'x'), detail: 'd'.repeat(L.maxTextChars) }));

/** Surfaces frost accepts (each also a valid A2UI v1.0 surface over frost's catalog: `surfaces-are-a2ui`). */
export const ACCEPTED_SURFACES: readonly (readonly [string, SurfaceInput])[] = [
  ['the fixture', surfaceFixture()],
  ['one literal tile', surfaceOf([tile('a')])],
  ['a tile with every field bound', surfaceOf([tile('a', { label: { '@path': '/l' }, value: { '@path': '/v' }, caption: { '@path': '/c' }, tone: 'bad' })], { l: 'Words', v: 1234, c: 'on the page' })],
  ['a tile with a zero and a negative number', surfaceOf([tile('a', { value: { '@path': '/z' } }), tile('b', { value: { '@path': '/n' } })], { z: 0, n: -3.5 })],
  ['a literal issue list with a heading', surfaceOf([issueListOf('list', [{ severity: 'error', title: 'No title', detail: 'Add one.' }, { severity: 'notice', title: 'Short page' }], { heading: 'Fix first' })])],
  ['an issue list bound to data, heading bound', surfaceOf([issueListOf('list', { '@path': '/issues' }, { heading: { '@path': '/h' } })], { issues: [{ severity: 'warning', title: 'T' }], h: 'Warnings' })],
  ['four suggestions', surfaceOf([1, 2, 3, 4].map((n) => suggestionOf(`s${n}`, `Ask question ${n}`)))],
  ['an 80-character label', surfaceOf([suggestionOf('s', `${'Explain '.repeat(10)}`.slice(0, L.maxLabelChars - 1).trimEnd().padEnd(L.maxLabelChars, 'x'))])],
  ['the most components', surfaceOf(Array.from({ length: L.maxComponents - 1 }, (_, n) => tile(`t${n}`)))],
  ['markup in a value stays text', surfaceOf([tile('a', { value: { '@path': '/v' } })], { v: '<img src=x onerror=alert(1)>' })],
  ['unused data', surfaceOf([tile('a')], { unused: 'kept out of the view', list: [{ severity: 'error', title: 'T' }] })],
  ['a large list once', surfaceOf([issueListOf('list', { '@path': '/issues' })], { issues: longIssues() })],
];
