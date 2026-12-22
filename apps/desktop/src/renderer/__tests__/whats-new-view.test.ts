// @vitest-environment jsdom
// Spec: specs/help.spec.ts (WHATS_NEW_TEXT), specs/whats-new.schema.ts (WhatsNewAnswerSchema)
// Acceptance: specs/help.feature.md (Chrome: whats-new-shown-once-across-remounts,
// whats-new-highlights-and-changelog, whats-new-timeline, whats-new-short-history)
import { act, createElement, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { HELP_LINK_NOTES, WHATS_NEW_TEXT } from '@app/specs/help.spec';
import type { WhatsNewAnswer } from '@app/specs/whats-new.schema';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const never = () => new Promise<never>(() => undefined);
const latest = { version: '1.2.0', date: '2026-11-01', title: 'New things', items: ['A thing'] };
const whatsNew = vi.fn(async (): Promise<WhatsNewAnswer> => ({ currentVersion: latest.version, releases: [latest] }));
const openLink = vi.fn(async () => 'unavailable');
let answerTake: (take: boolean) => void = () => undefined;
const takeWhatsNew = vi.fn(
  () =>
    new Promise<boolean>((resolve) => {
      answerTake = resolve;
    }),
);
vi.mock('../ipc', () => ({
  ipc: {
    help: {
      takeWhatsNew: { mutate: () => takeWhatsNew() },
      whatsNew: { query: whatsNew },
      watch: { query: never },
      openLink: { mutate: openLink },
    },
    gsc: { watch: { query: never } },
    account: { watch: { query: never }, settingsWatch: { query: never } },
  },
  actions: { focusPage: async () => false, listProjects: async () => [] },
}));

const { WhatsNewSheet } = await import('../components/WhatsNewView');
const { requestHelpSheet } = await import('../help-palette');

const roots: Root[] = [];
const host = document.createElement('div');
document.body.append(host);
afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
});

type Tab = { id: number; documentSeq: number; loading: boolean } | undefined;
function mount(tab: Tab): Root {
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(StrictMode, null, createElement(WhatsNewSheet, { tab, historySeq: undefined, onOpen: () => undefined }))));
  return root;
}
const sheet = () => host.querySelector('[data-testid="whats-new-view"]');

test('whats-new-shown-once-across-remounts', async () => {
  // Mounted (StrictMode runs the effect twice), unmounted and mounted again before main answers.
  const first = mount({ id: 1, documentSeq: 1, loading: true });
  act(() => first.unmount());
  roots.length = 0;
  const second = mount({ id: 1, documentSeq: 1, loading: true });
  expect(takeWhatsNew).toHaveBeenCalledOnce();
  // Main says this run follows a version change; the restored tab is still loading: not yet.
  await act(async () => answerTake(true));
  expect(sheet()).toBeNull();
  // The tab's document commits and it finishes loading: now it shows (a page change before it showed never closes it).
  act(() => second.render(createElement(StrictMode, null, createElement(WhatsNewSheet, { tab: { id: 1, documentSeq: 2, loading: false }, historySeq: undefined, onOpen: () => undefined }))));
  await act(async () => undefined);
  expect(sheet()).not.toBeNull();
  expect(sheet()!.textContent).toContain('New things');
  // A new document in the tab closes it, as other sheets.
  act(() => second.render(createElement(StrictMode, null, createElement(WhatsNewSheet, { tab: { id: 1, documentSeq: 3, loading: true }, historySeq: undefined, onOpen: () => undefined }))));
  expect(sheet()).toBeNull();
  // Shown once: a later mount neither asks main again nor shows it.
  act(() => second.unmount());
  roots.length = 0;
  mount({ id: 1, documentSeq: 3, loading: false });
  await act(async () => undefined);
  expect(sheet()).toBeNull();
  expect(takeWhatsNew).toHaveBeenCalledOnce();
});

test('whats-new-highlights-and-changelog', async () => {
  const previous = { version: '1.1.0', date: '2026-10-01', title: 'Earlier changes', items: ['One', 'Two'], url: 'https://github.com/SnowOpsHQ/frost/releases/tag/v1.1.0' };
  const first = { version: '1.0.0', date: '2026-09-01', title: 'First release', items: ['First feature'] };
  whatsNew.mockResolvedValueOnce({ currentVersion: latest.version, releases: [latest, previous, first] });
  mount(undefined);
  await act(async () => void requestHelpSheet('whats-new'));

  const feature = sheet()!.querySelector('article')!;
  expect(feature.textContent).toContain(WHATS_NEW_TEXT.latest);
  expect(feature.textContent).toContain(latest.title);
  expect(feature.textContent).toContain(latest.items[0]);
  expect(feature.querySelector('time')!.dateTime).toBe(latest.date);
  expect(feature.querySelector('time')!.textContent).toBe('Nov 1, 2026');
  expect(sheet()!.textContent!.split(latest.version)).toHaveLength(2);

  const history = sheet()!.querySelector('section')!;
  expect(history.querySelector('h2')!.textContent).toBe(WHATS_NEW_TEXT.changelog);
  const rows = [...history.querySelectorAll('details')];
  expect(rows).toHaveLength(2);
  for (const [i, release] of [previous, first].entries()) {
    const summary = rows[i]!.querySelector('summary')!;
    expect(rows[i]!.open).toBe(false);
    expect(summary.textContent).toContain(release.title);
    expect(summary.textContent).toContain(release.version);
    expect(summary.querySelector('time')!.dateTime).toBe(release.date);
  }
  const row = rows[0]!;
  act(() => row.querySelector('summary')!.click());
  expect(row.open).toBe(true);
  expect(rows[1]!.open).toBe(false);
  expect([...row.querySelectorAll('li')].map((item) => item.textContent)).toEqual(previous.items);
  expect(rows[1]!.querySelector('button')).toBeNull();
  expect(openLink).not.toHaveBeenCalled();
  await act(async () => row.querySelector('button')!.click());
  expect(openLink).toHaveBeenCalledWith({ link: 'release', version: previous.version });
  expect(row.querySelector('[role="status"]')!.textContent).toBe(HELP_LINK_NOTES.unavailable);
});

test('whats-new-timeline', async () => {
  const highlight = { lead: 'Themes', text: 'follow your system.' } as const;
  const note = { lead: 'On 1.0?', text: 'Install it by hand.', note: true } as const;
  const previous = { ...latest, version: '1.1.0', date: '2026-10-01', items: [highlight] };
  const lastYear = { ...latest, version: '1.0.0', date: '2025-12-30' };
  whatsNew.mockResolvedValueOnce({ currentVersion: latest.version, releases: [{ ...latest, items: [highlight, note, 'Plain text'] }, previous, lastYear] });
  mount(undefined);
  await act(async () => void requestHelpSheet('whats-new'));
  const feature = sheet()!.querySelector('article')!;
  expect(feature.querySelector('li strong')!.textContent).toBe('Themes');
  expect(feature.querySelector('svg')).toBeNull();
  expect([...feature.querySelectorAll('li')].map((item) => item.textContent)).toEqual(['Themes follow your system.', 'Plain text']);
  expect(sheet()!.querySelector('details li')!.textContent).toBe('Themes follow your system.');
  // A note for some readers follows the changes, out of their list.
  const apart = feature.querySelector('ul ~ p')!;
  expect(apart.textContent).toBe('On 1.0? Install it by hand.');
  // The year once, and again where it changes.
  expect([...sheet()!.querySelectorAll('time')].map((time) => time.textContent)).toEqual(['Nov 1, 2026', 'Oct 1', 'Dec 30, 2025']);
});

test('whats-new-short-history', async () => {
  mount(undefined);
  whatsNew.mockResolvedValueOnce({ currentVersion: '1.3.0', releases: [latest] });
  await act(async () => void requestHelpSheet('whats-new'));
  expect(sheet()!.textContent).toContain('1.3.0');
  expect(sheet()!.textContent).toContain(latest.version);
  expect(sheet()!.textContent).not.toContain(WHATS_NEW_TEXT.changelog);

  const close = () => act(() => host.querySelector<HTMLButtonElement>('[data-testid="whats-new-view-close"]')!.click());
  close();
  whatsNew.mockResolvedValueOnce({ currentVersion: null, releases: [] });
  await act(async () => void requestHelpSheet('whats-new'));
  expect(sheet()!.textContent).toContain(WHATS_NEW_TEXT.empty);
  expect(sheet()!.textContent).not.toContain(WHATS_NEW_TEXT.changelog);

  close();
  whatsNew.mockRejectedValueOnce(new Error('unavailable'));
  await act(async () => void requestHelpSheet('whats-new'));
  expect(sheet()!.textContent).toContain(WHATS_NEW_TEXT.unavailable);
});
