// @vitest-environment jsdom
// Spec: specs/account-settings.spec.ts (TELEMETRY_SETTINGS_TEXT), specs/telemetry-consent.schema.ts (TelemetryState)
// Acceptance: specs/account-settings.feature.md (Decisions: "Telemetry's 'no endpoint' notes are quiet"; Telemetry:
// telemetry-note-is-quiet, telemetry-switch-is-described)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { TELEMETRY_SETTINGS_TEXT } from '@app/specs/account-settings.spec';
import type { TelemetryState } from '@app/specs/telemetry-consent.schema';
import { DEFAULT_CONSENT } from '@app/specs/telemetry-privacy.spec';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = vi.hoisted(() => ({ state: null as unknown }));
vi.mock('../settings-hooks', () => ({ useTelemetryState: () => [{ state: read.state, failed: false }, async () => undefined] }));

const { TelemetrySettings } = await import('../settings-telemetry');

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

test('telemetry-note-is-quiet', () => {
  // Usage has no endpoint in this build; errors has one. Saved for this run only.
  read.state = { consent: DEFAULT_CONSENT, configured: { usage: false, errors: true }, persisted: false, version: 0 } satisfies TelemetryState;
  act(() => root.render(createElement(TelemetrySettings)));
  const note = host.querySelector<HTMLElement>('#telemetry-usage-note')!;
  expect(note.textContent).toBe(TELEMETRY_SETTINGS_TEXT.notConfigured);
  // Muted text, not an amber notice; still part of the switch's description.
  expect(note.className).toBe('row-card-help');
  expect(host.querySelector('[data-testid="telemetry-toggle-usage"]')!.getAttribute('aria-describedby')!.split(' ')).toContain('telemetry-usage-note');
  expect(host.querySelector('#telemetry-errors-note')).toBeNull();
  // The run-only note says a choice will not last: it stays a notice.
  expect(host.querySelector('[data-testid="telemetry-run-only"]')!.className).toBe('settings-notice');
  expect(host.querySelectorAll('.settings-notice')).toHaveLength(1);
});

test('telemetry-switch-is-described', () => {
  read.state = { consent: DEFAULT_CONSENT, configured: { usage: false, errors: false }, persisted: true, version: 0 } satisfies TelemetryState;
  act(() => root.render(createElement(TelemetrySettings)));
  expect(host.querySelectorAll('.row-card')).toHaveLength(1);
  const described = (channel: string) =>
    host
      .querySelector(`[data-testid="telemetry-toggle-${channel}"]`)!
      .getAttribute('aria-describedby')!
      .split(' ')
      .map((id) => document.getElementById(id)!.textContent)
      .join(' ');
  for (const [channel, terms] of [['usage', ['Sent', 'Never sent']], ['errors', ['Sent', 'Scrubbed']]] as const) {
    const facts = document.getElementById(`telemetry-${channel}-facts`)!;
    expect(facts.tagName).toBe('DL');
    expect([...facts.querySelectorAll('dt')].map((term) => term.textContent)).toEqual(terms);
    for (const detail of facts.querySelectorAll('dd')) expect(described(channel)).toContain(detail.textContent);
    // What holds for both is said once, before either switch, and still in each switch's description.
    expect(document.getElementById('telemetry-both')!.compareDocumentPosition(host.querySelector(`[data-testid="telemetry-toggle-${channel}"]`)!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(described(channel)).toContain(TELEMETRY_SETTINGS_TEXT.ipAddress);
    expect(described(channel)).toContain(TELEMETRY_SETTINGS_TEXT.neitherConfigured);
    expect(host.querySelector(`#telemetry-${channel}-note`)).toBeNull();
  }
  expect(host.textContent!.split(TELEMETRY_SETTINGS_TEXT.ipAddress)).toHaveLength(2);
});
