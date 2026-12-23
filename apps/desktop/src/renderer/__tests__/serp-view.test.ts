// Spec: specs/serp-service.spec.ts (SERP_OUTLINE_STYLES, SERP_NOT_SERP_MESSAGE), specs/serp.spec.ts
// (SERP_UNREADABLE_MESSAGES, SERP_TRUNCATED_NOTE, SERP_DEVICE_LABELS), specs/serp-selector-pack.spec.ts
// (SERP_RESULT_TYPE_LABELS, PACK_UPDATE_MESSAGES), specs/intent-classifier.spec.ts (INTENT_LABEL_NAMES,
// INTENT_DEFINITIONS, INTENT_STATE_MESSAGES)
// Acceptance: specs/serp-panels.feature.md (SERP panel view model)
import { describe, expect, test } from 'vitest';
import { INTENT_DEFINITIONS, INTENT_STATE_MESSAGES } from '@app/specs/intent-classifier.spec';
import { PACK_UPDATE_MESSAGES, SERP_RESULT_TYPES, type SerpResultType } from '@app/specs/serp-selector-pack.spec';
import type { PackStatus, SerpState } from '@app/specs/serp-service.schema';
import { SERP_NOT_SERP_MESSAGE, SERP_OUTLINE_STYLES } from '@app/specs/serp-service.spec';
import type { SearchParams } from '@app/specs/serp-search-params.schema';
import type { SerpComposition, SerpReady } from '@app/specs/serp-snapshot.schema';
import { SERP_TRUNCATED_NOTE, SERP_UNREADABLE_MESSAGES } from '@app/specs/serp.spec';
import {
  NO_TITLE,
  UNREADABLE_TITLE,
  compositionSegments,
  compositionSummary,
  domainSwitch,
  forgetSerp,
  intentChip,
  knownSerp,
  noOwnersText,
  ownerCountText,
  ownershipLabel,
  ownershipNote,
  ownershipRows,
  ownershipWords,
  unknownOwners,
  domainLabels,
  ownershipTitle,
  packStatusText,
  packUpdateLine,
  percent,
  rememberSerp,
  readAtText,
  resultRows,
  searchShown,
  searchContext,
  serpFooter,
  serpIsCurrent,
  serpParams,
  serpStateView,
} from '../serp-view';

const PARAMS: SearchParams = {
  engine: 'google',
  engineLabel: 'Google',
  query: 'green tea',
  gl: 'uk',
  hl: 'en',
  device: 'mobile',
  page: 2,
  offset: 10,
  url: 'https://www.google.com/search?q=green+tea&gl=uk&hl=en&start=10',
};

function counts(values: Partial<Record<SerpResultType, number>>): Record<SerpResultType, number> {
  return Object.fromEntries(SERP_RESULT_TYPES.map((type) => [type, values[type] ?? 0])) as Record<SerpResultType, number>;
}

const SNAPSHOT: SerpReady = {
  status: 'ready',
  params: { ...PARAMS, page: 1, offset: null },
  packVersion: 3,
  results: [
    { rank: 1, type: 'ad', position: 1, featureSlot: null, title: 'Tea shop', url: 'https://www.google.com/aclk?x', redirected: false, domain: 'google.com' },
    { rank: 2, type: 'featured-snippet', position: null, featureSlot: 1, title: 'What green tea is', url: 'https://tea.example/what', redirected: true, domain: 'tea.example' },
    { rank: 3, type: 'organic', position: 1, featureSlot: null, title: 'Green tea guide', url: 'https://tea.example/guide', redirected: true, domain: 'tea.example' },
    { rank: 4, type: 'people-also-ask', position: null, featureSlot: 2, title: 'Is green tea good?', url: null, redirected: false, domain: null },
    { rank: 5, type: 'organic', position: 2, featureSlot: null, title: '', url: 'https://leaves.example/', redirected: false, domain: 'leaves.example' },
    { rank: 6, type: 'organic', position: 3, featureSlot: null, title: 'More tea', url: 'https://tea.example/more', redirected: false, domain: 'tea.example' },
  ],
  composition: { counts: counts({ ad: 1, 'featured-snippet': 1, organic: 3, 'people-also-ask': 1 }), features: [] },
  ownership: {
    page: 1,
    organic: 3,
    complete: true,
    domains: [
      { domain: 'tea.example', count: 2, share: 2 / 3, positions: [1, 3], best: 1 },
      { domain: 'leaves.example', count: 1, share: 1 / 3, positions: [2], best: 2 },
    ],
  },
  truncated: false,
};

/** The same page with one organic result whose redirect could not be read: main keeps its address, with no owner. */
const unknownOwner: SerpReady = {
  ...SNAPSHOT,
  results: SNAPSHOT.results.map((result) => (result.rank === 5 ? { ...result, url: 'https://www.google.com/url?x=1', domain: null } : result)),
  ownership: { ...SNAPSHOT.ownership, organic: 2, domains: [{ domain: 'tea.example', count: 2, share: 1, positions: [1, 3], best: 1 }] },
};

const PACK: PackStatus = { state: 'ready', version: 3, source: 'remote', published: '2026-10-28', lastUpdate: null, checking: false };

describe('SERP panel view model', () => {
  test('serp-search-context', () => {
    expect(searchContext(PARAMS)).toEqual({ engine: 'Google', device: 'Mobile', page: '2', country: 'uk', language: 'en', place: 'From your own connection' });
    expect(searchContext({ ...PARAMS, gl: null, hl: null, device: 'desktop', page: 1 })).toMatchObject({ device: 'Desktop', page: '1', country: null, language: null });
    // A location tab's place, as the user named it.
    expect(searchContext({ ...PARAMS, location: { via: 'proxy', label: 'Berlin' } }).place).toBe('From Berlin');
    const noon = new Date(2026, 10, 24, 12, 5).getTime();
    expect(readAtText(noon, noon + 60_000, 'en-GB')).toBe('read 12:05');
    expect(readAtText(noon, noon + 86_400_000, 'en-GB')).toBe('read 24 Nov, 12:05');
    expect(readAtText(noon, new Date(2027, 0, 2).getTime(), 'en-GB')).toBe('read 24 Nov 2026, 12:05');
  });

  test('serp-params-labels', () => {
    // Which states carry parameters.
    expect(serpParams({ status: 'pending', tabId: 1, documentSeq: 1, url: PARAMS.url, params: PARAMS })).toBe(PARAMS);
    expect(serpParams({ status: 'ready', tabId: 1, documentSeq: 1, url: PARAMS.url, readAt: 1, snapshot: SNAPSHOT })).toBe(SNAPSHOT.params);
    expect(serpParams({ status: 'unreadable', tabId: 1, documentSeq: 1, url: PARAMS.url, readAt: 1, reason: 'no-container', params: PARAMS, packVersion: 3 })).toBe(PARAMS);
    expect(serpParams({ status: 'unreadable', tabId: 1, documentSeq: 1, url: PARAMS.url, readAt: 1, reason: 'invalid-answer', params: null, packVersion: 3 })).toBeNull();
    expect(serpParams({ status: 'not-serp', tabId: 1, url: 'https://tea.example/' })).toBeNull();
    expect(serpParams({ status: 'disabled', tabId: 1, reason: 'pack-invalid' })).toBeNull();
  });

  test('serp-reading-of-the-shown-page', () => {
    // Addresses are compared whole.
    const long = `${PARAMS.url}&oq=${'x'.repeat(3_000)}`;
    expect(serpIsCurrent({ status: 'pending', tabId: 1, documentSeq: 4, url: `${long}a`, params: PARAMS }, { id: 1, url: `${long}b`, documentSeq: 4 })).toBe(false);
    const tab = { id: 1, url: PARAMS.url, documentSeq: 4 };
    const pending: SerpState = { status: 'pending', tabId: 1, documentSeq: 4, url: PARAMS.url, params: PARAMS };
    expect(serpIsCurrent(pending, tab)).toBe(true);
    // A place in the page, and a sign-in the chrome's copy of the address leaves out, are no other page.
    expect(serpIsCurrent(pending, { ...tab, url: `${PARAMS.url}#more` })).toBe(true);
    expect(serpIsCurrent({ status: 'not-serp', tabId: 1, url: 'https://me:secret@tea.example/' }, { ...tab, url: 'https://tea.example/' })).toBe(true);
    // Another document (a reload too), another address.
    expect(serpIsCurrent(pending, { ...tab, documentSeq: 5 })).toBe(false);
    expect(serpIsCurrent(pending, { ...tab, url: 'https://www.google.com/search?q=coffee' })).toBe(false);
    expect(serpIsCurrent({ status: 'not-serp', tabId: 1, url: 'https://tea.example/' }, tab)).toBe(false);
    // Not repeated (too long; the watch asks for each page, serp-answer-for-the-page-before), and the same for every page.
    expect(serpIsCurrent({ status: 'not-serp', tabId: 1, url: '' }, tab)).toBe(true);
    expect(serpIsCurrent({ status: 'disabled', tabId: 1, reason: 'pack-invalid' }, tab)).toBe(true);
    // What "Open in" stands for.
    expect(searchShown(pending)).toEqual({ page: { tabId: 1, documentSeq: 4, url: PARAMS.url }, engine: 'google', query: 'green tea' });
    expect(searchShown({ status: 'not-serp', tabId: 1, url: PARAMS.url })).toBeNull();
  });

  test('serp-composition-segments', () => {
    const segments = compositionSegments(SNAPSHOT.composition);
    // SERP_RESULT_TYPES order, only the types present.
    expect(segments.map((segment) => segment.type)).toEqual(['organic', 'ad', 'featured-snippet', 'people-also-ask']);
    expect(segments.map((segment) => segment.count)).toEqual([3, 1, 1, 1]);
    expect(segments.map((segment) => segment.color)).toEqual(segments.map((segment) => SERP_OUTLINE_STYLES[segment.type].color));
    expect(compositionSummary(SNAPSHOT.composition)).toBe('6 results: Organic result 3, Ad 1, Featured snippet 1, Related questions 1');
    expect(compositionSummary(SNAPSHOT.composition, true)).toBe('6 results read · partial: Organic result 3, Ad 1, Featured snippet 1, Related questions 1');
    const ready = { status: 'ready', tabId: 1, documentSeq: 1, url: PARAMS.url, readAt: 1, snapshot: SNAPSHOT } as const;
    expect(serpFooter(ready)).toBe('6 results on page');
    expect(serpFooter({ ...ready, snapshot: { ...SNAPSHOT, truncated: true } })).toBe('6 results read · partial');
    expect(serpFooter({ status: 'not-serp', tabId: 1, url: '' })).toBe('No results read');
    expect(serpFooter(null)).toBe('Reading results…');
    const empty: SerpComposition = { counts: counts({}), features: [] };
    expect(compositionSegments(empty)).toEqual([]);
    expect(compositionSummary(empty)).toBe('No results read');
    expect(compositionSummary({ counts: counts({ organic: 1 }), features: [] })).toBe('1 result: Organic result 1');
  });

  test('serp-ownership-rows', () => {
    expect(ownershipRows(SNAPSHOT.ownership)).toEqual([
      { domain: 'tea.example', count: 2, share: '67%', positions: '1, 3' },
      { domain: 'leaves.example', count: 1, share: '33%', positions: '2' },
    ]);
    expect(ownershipTitle(SNAPSHOT.ownership)).toBe('Who owns page 1');
    expect(ownershipTitle({ ...SNAPSHOT.ownership, page: 3 })).toBe('Who owns page 3');
    expect(ownershipNote(SNAPSHOT.ownership)).toBeNull();
    // Each domain's number of results in words, and what its share is of.
    expect(ownershipWords(SNAPSHOT.ownership, 2)).toEqual({ of: 'organic', results: '2 results' });
    expect(ownershipWords(SNAPSHOT.ownership, 1).results).toBe('1 result');
    expect(ownershipLabel(SNAPSHOT.ownership)).toBe('Who owns page 1, organic results only');
    expect(noOwnersText(SNAPSHOT.ownership)).toBe('No organic results with a link on this page.');
    // Organic results were cut: all of it is of what was read.
    const cut = { ...SNAPSHOT.ownership, complete: false };
    expect(ownershipNote(cut)).toBe(SERP_TRUNCATED_NOTE);
    expect(ownershipWords(cut, 1)).toEqual({ of: 'of organic read', results: '1 result read' });
    expect(ownershipLabel(cut)).toBe('Who owns page 1, the organic results read only');
    expect(noOwnersText(cut)).toBe('No organic results with a link among the results read.');
  });

  test('serp-owner-count', () => {
    const { ownership } = SNAPSHOT;
    const one = { ...ownership, domains: ownership.domains.slice(0, 1) };
    expect([ownerCountText(ownership), ownerCountText(one)]).toEqual(['2 organic domains', '1 organic domain']);
    expect(ownerCountText(ownership, 1)).toBe('2 known organic domains');
    expect(ownerCountText({ ...ownership, complete: false })).toBe('2 organic domains among the results read');
    expect(ownerCountText({ ...one, complete: false }, 3)).toBe('1 known organic domain among the results read');
    const none = { ...ownership, organic: 0, domains: [] };
    expect([ownerCountText(none), ownerCountText(none, 2)]).toEqual([noOwnersText(none), noOwnersText(none, 2)]);
  });

  test('serp-owners-not-known', () => {
    expect(unknownOwners(SNAPSHOT)).toBe(0);
    expect(unknownOwners(unknownOwner)).toBe(1);
    // All that are known are one site's: 100% of those, never of the page's.
    expect(ownershipRows(unknownOwner.ownership)[0]!.share).toBe('100%');
    expect(ownershipWords(unknownOwner.ownership, 2, 1)).toEqual({ of: 'of organic with a known owner', results: '2 results' });
    expect(ownershipLabel(unknownOwner.ownership, 1)).toBe('Who owns page 1, the organic results with a known owner only');
    expect(ownershipNote(unknownOwner.ownership, 1)).toBe('1 organic result is not counted: its link does not say whose it is.');
    expect(ownershipNote(unknownOwner.ownership, 2)).toBe('2 organic results are not counted: their links do not say whose they are.');
    const cut = { ...unknownOwner.ownership, complete: false };
    expect(ownershipWords(cut, 1, 1)).toEqual({ of: 'of organic read with a known owner', results: '1 result read' });
    expect(ownershipLabel(cut, 1)).toBe('Who owns page 1, the organic results read with a known owner only');
    expect(ownershipNote(cut, 1)).toBe(`1 organic result is not counted: its link does not say whose it is. ${SERP_TRUNCATED_NOTE}`);
    // None is known: not "without a link".
    expect(noOwnersText({ ...unknownOwner.ownership, organic: 0, domains: [] }, 3)).toBe('No owner is known: the links of the 3 organic results read do not say whose they are.');
    expect(noOwnersText({ ...unknownOwner.ownership, organic: 0, domains: [] }, 1)).toBe('No owner is known: the link of the 1 organic result read does not say whose it is.');
    // A picked domain may be the owner that is not known.
    expect(domainSwitch(ownershipRows(unknownOwner.ownership), unknownOwner.results, 'google.com', false, true, 1).shown.at(-1)!.absent).toBe('No organic result among those with a known owner');
    expect(domainSwitch(ownershipRows(unknownOwner.ownership), unknownOwner.results, 'gone.example', false, true, 1).shown.at(-1)!.absent).toBe('Not found in the 6 results read, 1 of them with no known owner');
  });

  test('serp-domain-switch', () => {
    const rows = ['a', 'b', 'c', 'd', 'e', 'f'].map((name, i) => ({ domain: `${name}.example`, count: 1, share: '17%', positions: String(i + 1) }));
    const names = (view: ReturnType<typeof domainSwitch>) => view.shown.map((row) => row.domain[0]).join('');
    const short = domainSwitch(rows, SNAPSHOT.results, null, false);
    expect([names(short), short.more]).toEqual(['abcd', 2]);
    expect(names(domainSwitch(rows, SNAPSHOT.results, null, true))).toBe('abcdef');
    // Four or fewer: nothing to fold.
    expect(domainSwitch(rows.slice(0, 4), SNAPSHOT.results, null, false).more).toBe(0);
    // The picked one shows even when it is past the fourth.
    const past = domainSwitch(rows, SNAPSHOT.results, 'f.example', false);
    expect([names(past), past.more]).toEqual(['abcdf', 1]);
    expect(past.shown.at(-1)!.absent).toBeNull();
    // Picked on another page of the search, and not in what was read here: said so, nothing more.
    const gone = domainSwitch(rows, SNAPSHOT.results, 'gone.example', false);
    expect([gone.shown.at(-1)!.domain, gone.shown.at(-1)!.absent, gone.more]).toEqual(['gone.example', 'Not found in the 6 results read', 2]);
    expect(domainSwitch([], SNAPSHOT.results.slice(0, 1), 'gone.example', false).shown[0]!.absent).toBe('Not found in the 1 result read');
    // On the page, but in no organic result.
    expect(domainSwitch(rows, SNAPSHOT.results, 'google.com', false).shown.at(-1)!.absent).toBe('No organic result');
    // Organic results were cut: only that none was read.
    expect(domainSwitch(rows, SNAPSHOT.results, 'google.com', false, false).shown.at(-1)!.absent).toBe('No organic result among those read');
  });

  test('domain-labels', () => {
    // A break opportunity goes after each dot; joined, the labels are the domain.
    expect(domainLabels('www.seriouseats.com')).toEqual(['www.', 'seriouseats.', 'com']);
    expect(domainLabels('coffee-brewing-guides.example.co.uk')).toEqual(['coffee-brewing-guides.', 'example.', 'co.', 'uk']);
    expect(domainLabels('localhost')).toEqual(['localhost']);
    const long = 'shop.the-very-long-green-tea-company-of-great-britain.co.uk';
    expect(domainLabels(long).join('')).toBe(long);
  });

  test('serp-result-rows', () => {
    const rows = resultRows(SNAPSHOT);
    expect(rows.map((row) => row.rank)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(rows.map((row) => [row.typeLabel, row.position])).toEqual([['Ad', 1], ['Featured snippet', null], ['Organic', 1], ['Related questions', null], ['Organic', 2], ['Organic', 3]]);
    expect(rows.map((row) => row.color)).toEqual(SNAPSHOT.results.map((result) => SERP_OUTLINE_STYLES[result.type].color));
    expect(rows[4]!.title).toBe(NO_TITLE);
    expect(rows[3]!.domain).toBeNull();
    // A result without a link, and one whose link does not say whose it is.
    expect(rows[3]!.noOwner).toBe('No link');
    expect(resultRows(unknownOwner).map((row) => row.noOwner)).toEqual([null, null, null, 'No link', 'Owner not known', null]);
    expect(rows[2]).toMatchObject({ rank: 3, type: 'organic', title: 'Green tea guide', domain: 'tea.example' });
  });

  test('serp-intent-chip', () => {
    const ready = intentChip({ state: 'ready', result: { label: 'commercial', confidence: 0.874, scores: { informational: 0.1, navigational: 0.01, commercial: 0.874, transactional: 0.016 }, model: 'fake' } });
    expect(ready).toEqual({ kind: 'ready', label: 'Commercial', definition: INTENT_DEFINITIONS.commercial, confidence: '87%' });
    expect(intentChip({ state: 'model-missing' })).toEqual({ kind: 'state', state: 'model-missing', message: INTENT_STATE_MESSAGES['model-missing'], enable: true });
    expect(intentChip({ state: 'downloading' })).toEqual({ kind: 'state', state: 'downloading', message: INTENT_STATE_MESSAGES.downloading, enable: false });
    expect(intentChip({ state: 'unavailable' })).toEqual({ kind: 'state', state: 'unavailable', message: INTENT_STATE_MESSAGES.unavailable, enable: false });
    expect(intentChip({ state: 'no-query' })).toEqual({ kind: 'none' });
    expect(intentChip(null)).toEqual({ kind: 'none' });
    expect(percent(0)).toBe('0%');
    expect(percent(0.996)).toBe('100%');
    expect(percent(0.5)).toBe('50%');
  });

  test('serp-state-messages', () => {
    const states: SerpState[] = [
      { status: 'not-serp', tabId: 1, url: 'https://tea.example/' },
      { status: 'pending', tabId: 1, documentSeq: 1, url: PARAMS.url, params: PARAMS },
      { status: 'ready', tabId: 1, documentSeq: 1, url: PARAMS.url, readAt: 1, snapshot: SNAPSHOT },
      { status: 'unreadable', tabId: 1, documentSeq: 1, url: PARAMS.url, readAt: 1, reason: 'no-container', params: PARAMS, packVersion: 3 },
      { status: 'disabled', tabId: 1, reason: 'pack-invalid' },
    ];
    const [notSerp, pending, ready, unreadable, disabled] = states.map(serpStateView);
    expect(notSerp).toMatchObject({ kind: 'not-serp', title: SERP_NOT_SERP_MESSAGE, offerUpdate: false });
    expect(pending).toMatchObject({ kind: 'pending', offerUpdate: false });
    expect(pending!.title).toMatch(/Reading/);
    expect(ready).toMatchObject({ kind: 'ready', offerUpdate: false });
    expect(unreadable).toEqual({ kind: 'unreadable', title: UNREADABLE_TITLE, message: SERP_UNREADABLE_MESSAGES['no-container'], reason: 'no-container', offerUpdate: true });
    expect(UNREADABLE_TITLE).toBe('Couldn’t read this layout');
    expect(disabled).toMatchObject({ kind: 'disabled', message: SERP_UNREADABLE_MESSAGES['pack-invalid'], reason: 'pack-invalid', offerUpdate: false });
  });

  test('serp-pack-status-text', () => {
    expect(packStatusText(PACK)).toBe('Selectors v3 · installed update · published 2026-10-28');
    expect(packStatusText({ ...PACK, source: 'bundled', version: 1 })).toBe('Selectors v1 · bundled with frost · published 2026-10-28');
    expect(packStatusText({ state: 'disabled', version: null, source: null, published: null, lastUpdate: null, checking: false })).toBe('Selectors disabled: the bundled pack failed verification');
    expect(packUpdateLine(PACK)).toBeNull();
    expect(packUpdateLine({ ...PACK, checking: true })).toBe('Checking for selector updates…');
    for (const outcome of ['installed', 'not-newer', 'bad-signature', 'unreachable'] as const) expect(packUpdateLine({ ...PACK, lastUpdate: { outcome, at: 1 } })).toBe(PACK_UPDATE_MESSAGES[outcome]);
  });

  test('serp-known-state', () => {
    // What the palette reads: the last state a panel saw for the tab, forgotten once no panel watches it.
    const state = { version: 3, tabId: 7, serp: { status: 'not-serp', tabId: 7, url: 'https://tea.example/' }, outlines: false, intent: null, pack: PACK } as const;
    expect(knownSerp(7)).toBeUndefined();
    rememberSerp(state);
    expect(knownSerp(7)).toBe(state);
    forgetSerp(7);
    expect(knownSerp(7)).toBeUndefined();
  });
});
