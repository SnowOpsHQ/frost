// Spec: specs/page-ref.spec.ts (PageRef)
// Acceptance: specs/skills.feature.md (Running: skill-page-of-a-tab)
import { expect, test } from 'vitest';
import { skillTabPage } from '../tab-page';

const URL_A = 'https://example.com/a';
const tabs = [
  { id: 1, url: '', documentSeq: 0 },
  { id: 2, url: URL_A, documentSeq: 3 },
];

test('skill-page-of-a-tab', () => {
  // A new tab: no live contents yet, and it is there.
  expect(skillTabPage(1, tabs, null)).toEqual({ ref: { tabId: 1, documentSeq: 0, url: '' }, url: null, title: null });
  // A closed tab.
  expect(skillTabPage(9, tabs, null)).toBeNull();
  expect(skillTabPage(9, tabs, { url: URL_A, title: 'A' })).toBeNull();
  // A page.
  expect(skillTabPage(2, tabs, { url: `${URL_A}#top`, title: 'A' })).toEqual({ ref: { tabId: 2, documentSeq: 3, url: URL_A }, url: `${URL_A}#top`, title: 'A' });
  expect(skillTabPage(2, tabs, { url: URL_A, title: '' })?.title).toBeNull();
  // The live page counts, not the tab strip's copy of its address: the user saw another one.
  expect(skillTabPage(2, tabs, { url: 'https://example.com/b', title: 'B' })?.ref.url).toBe('https://example.com/b');
  // A first load that has not answered, and a restored tab not shown yet (or a crash that took the contents):
  // the tab the user saw, and no page to name.
  const none = { ref: { tabId: 2, documentSeq: 3, url: URL_A }, url: null, title: null };
  expect(skillTabPage(2, tabs, { url: '', title: 'about:blank' })).toEqual(none);
  expect(skillTabPage(2, tabs, null)).toEqual(none);
});
