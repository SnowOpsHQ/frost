// @vitest-environment jsdom
// Spec: specs/help.spec.ts (ABOUT_TEXT)
// Acceptance: specs/help.feature.md (About frost: about-version-card, about-help-actions),
// specs/update-client.feature.md (update-notice-release-notes)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ABOUT_TEXT, type HelpSheet } from '@app/specs/help.spec';
import type { WhatsNewAnswer } from '@app/specs/whats-new.schema';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const never = () => new Promise<never>(() => undefined);
const running = {
  version: '1.2.0',
  date: '2026-11-01',
  title: 'New things',
  items: [{ lead: 'On 1.0?', text: 'Install it by hand.', note: true as const }, { lead: 'Audits', text: 'reach 2.5 times the speed. Select Audit to try.' }, 'Plain text.', { lead: 'Links', text: 'open faster.' }, 'A fourth change.'],
};
const newer = { version: '1.3.0', date: '2026-12-01', title: 'Not this one', items: ['Later'] };
const whatsNew = vi.fn(async (): Promise<WhatsNewAnswer> => ({ currentVersion: '1.2.0', releases: [newer, running] }));
const feedback = vi.fn(async (_input: unknown) => 'copied');
vi.mock('../ipc', () => ({
  ipc: {
    help: { watch: { query: never }, whatsNew: { query: () => whatsNew() }, feedback: { mutate: (input: unknown) => feedback(input) } },
    gsc: { watch: { query: never } },
    account: { watch: { query: never }, settingsWatch: { query: never } },
  },
  actions: { focusPage: async () => false, listProjects: async () => [] },
}));
const update = vi.hoisted(() => ({ status: { kind: 'disabled' } as object, skip: vi.fn(), setChecks: vi.fn() }));
vi.mock('../hooks/useUpdate', () => ({
  updateActions: { skip: update.skip, setChecks: update.setChecks },
  useUpdateSnapshot: () => ({ currentVersion: '1.2.0', chromiumVersion: '156.0.1', electronVersion: '45.8.2', lastCheckedAt: null, status: update.status }),
}));

const { AboutContent } = await import('../components/AboutView');
const { onHelpSheetRequest, requestReleaseNotes } = await import('../help-palette');

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const show = () => act(async () => root.render(createElement(AboutContent)));
const button = (name: string) => [...host.querySelectorAll('button')].find((el) => el.textContent === name)!;
const changes = () => host.querySelector('[data-testid="about-changes"]');

test('about-version-card', async () => {
  await show();
  await act(async () => button(ABOUT_TEXT.copy).click());
  expect(feedback).toHaveBeenCalledExactlyOnceWith({ action: 'copy-body', body: 'frost 1.2.0\nChromium 156.0.1\nElectron 45.8.2' });
  expect(host.querySelector('[data-testid="about-copy-status"]')!.textContent).toBe(ABOUT_TEXT.copied);
  feedback.mockRejectedValueOnce(new Error('gone'));
  await act(async () => button(ABOUT_TEXT.copy).click());
  expect(host.querySelector('[data-testid="about-copy-status"]')!.textContent).toBe(ABOUT_TEXT.copyFailed);

  // The running version's own changes, not the newest entry's; first sentences; no note for some readers.
  expect(changes()!.textContent).toContain('Nov 1, 2026');
  expect(changes()!.querySelector('h2')!.textContent).toBe(running.title);
  expect([...changes()!.querySelectorAll('li')].map((item) => item.textContent)).toEqual(['Audits reach 2.5 times the speed.', 'Plain text.', 'Links open faster.']);
});

test('about-version-card without notes for the running version', async () => {
  whatsNew.mockResolvedValueOnce({ currentVersion: '1.2.0', releases: [newer] });
  await show();
  expect(changes()).toBeNull();
  expect(host.textContent).toContain('Updates');
});

test('about-help-actions', async () => {
  const asked: HelpSheet[] = [];
  const stop = onHelpSheetRequest((sheet) => asked.push(sheet));
  await show();
  expect(host.textContent).toContain(ABOUT_TEXT.help);
  act(() => button(ABOUT_TEXT.everything).click());
  act(() => button('Export diagnostics…').click());
  act(() => button('Send feedback').click());
  expect(asked).toEqual(['whats-new', 'diagnostics', 'feedback']);
  stop();
});

test('update-notice-release-notes', async () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  update.status = { kind: 'available', version: '1.3.0', size: 1024, required: false, notes: 'What is new.' };
  try {
    // Opened from the menu: folded, and left where it is.
    await show();
    expect(host.querySelector('[data-testid="update-notes"]')).toBeNull();
    expect(scroll).not.toHaveBeenCalled();
    // Asked for: unfolded beside the version card, and brought into view.
    act(() => requestReleaseNotes());
    expect(host.querySelector('[data-testid="update-notes"]')?.textContent).toBe('What is new.');
    expect(scroll.mock.contexts).toEqual([host.querySelector('.about-updates')]);
    expect(host.querySelector('.about-card')).not.toBeNull();
  } finally {
    update.status = { kind: 'disabled' };
  }
});

test('about-updates-keep-focus', async () => {
  update.status = { kind: 'available', version: '1.3.0', size: 1024, required: false, notes: '' };
  try {
    await show();
    const primary = button('Download');
    // Skip goes with the offer: focus goes to the button that stays.
    const skip = button('Skip this version');
    skip.focus();
    update.skip.mockImplementation(async () => {
      update.status = { kind: 'up-to-date', skipped: '1.3.0' };
      return {};
    });
    await act(async () => skip.click());
    await show();
    expect(host.querySelector('.about-updates [role="status"]')?.textContent).toBe('You skipped frost 1.3.0. The next version will be offered.');
    expect(button('Skip this version')).toBeUndefined();
    expect(document.activeElement).toBe(primary);
    // So it does when nothing here was pressed: a scheduled check takes the offer away.
    for (const name of ['Skip this version', 'Release notes']) {
      update.status = { kind: 'available', version: '1.3.0', size: 1024, required: false, notes: 'New.' };
      await show();
      button(name).focus();
      update.status = { kind: 'checking' };
      await show();
      expect(button(name)).toBeUndefined();
      expect(document.activeElement, name).toBe(primary);
    }
    // The setting stays: while it saves it is guarded, not disabled.
    const automatic = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    automatic.focus();
    let finish = (_state: object) => undefined as void;
    update.setChecks.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    act(() => automatic.click());
    expect(automatic.disabled).toBe(false);
    act(() => automatic.click());
    expect(update.setChecks).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(automatic);
    await act(async () => finish({}));
  } finally {
    update.status = { kind: 'disabled' };
  }
});
