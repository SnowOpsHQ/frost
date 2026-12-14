// Compact show_surface arguments (specs/agent-surfaces.feature.md). Main expands each of these
// into an A2UI v1.0 Column before resolving the view.
import { AGENT_SURFACE_LIMITS as L, SURFACE_FIXTURE_INPUT } from '@app/specs/agent-surfaces.spec';

const tile = { label: 'Score', value: '72' };
const issue = { severity: 'notice', title: 'Short page' };

/** Fill an input to the wire limit, including quotes which JSON escapes as two characters. */
export function largestSurfaceInput() {
  const quoted = '"'.repeat(L.maxTextChars);
  const items = [{ label: quoted, value: quoted, caption: quoted }];
  while (JSON.stringify({ items }).length < L.maxChars) items.push({ label: quoted, value: quoted, caption: quoted });
  let over = JSON.stringify({ items }).length - L.maxChars;
  for (const item of items) {
    if (over <= 0) break;
    const remove = Math.min(quoted.length - 1, Math.ceil(over / 2));
    item.caption = quoted.slice(remove) + (over % 2 ? 'x' : '');
    over = JSON.stringify({ items }).length - L.maxChars;
  }
  return { items };
}

export const ACCEPTED_SURFACES = [
  ['the fixture', SURFACE_FIXTURE_INPUT],
  ['one literal tile', { items: [tile] }],
  ['a tile with every field', { items: [{ label: 'Words', value: '1,234', caption: 'on the page', tone: 'bad' }] }],
  ['zero and a negative number', { items: [{ ...tile, value: '0' }, { ...tile, value: '-3.5' }] }],
  ['an issue list with a heading', { items: [{ heading: 'Fix first', issues: [{ severity: 'error', title: 'No title', detail: 'Add one.' }, issue] }] }],
  ['a list without a heading', { items: [{ issues: [issue] }] }],
  ['four suggestions', { items: [1, 2, 3, 4].map((n) => ({ suggest: `Ask question ${n}` })) }],
  ['an 80-character label', { items: [{ suggest: 'Explain'.padEnd(L.maxLabelChars, 'x') }] }],
  ['the most components', { items: Array.from({ length: L.maxComponents - 1 }, () => tile) }],
  ['markup stays text', { items: [{ ...tile, value: '<img src=x onerror=alert(1)>' }] }],
  ['interleaved items', { items: [{ suggest: 'Ask' }, tile, { issues: [issue] }, tile, { suggest: 'Ask' }] }],
  ['the largest list', { items: [{ issues: Array.from({ length: L.maxIssues }, () => ({ severity: 'warning', title: 'x'.repeat(L.maxTextChars), detail: 'd'.repeat(L.maxTextChars) })) }] }],
  ['the largest input', largestSurfaceInput()],
] as const;
