// Spec: specs/browse-guard.spec.ts (CERT_ERROR_CODE_RANGE, UNREACHABLE_ERROR_CODES, OFFLINE_ERROR_CODES,
// LOAD_ERROR_TITLES, CRASH_TITLE) · Acceptance: specs/browse-guard.feature.md (Renderer)
import { describe, expect, test } from 'vitest';
import {
  CERT_ERROR_CODE_RANGE,
  CERT_ERROR_WARNING,
  CRASH_TITLE,
  INSECURE_RESPONSE_ERROR_CODE,
  LOAD_ERROR_STOPS,
  LOAD_ERROR_TITLES,
  LOAD_STEPS,
  OFFLINE_ERROR_CODES,
  OFFLINE_PRESET_ERROR,
  UNREACHABLE_ERROR_CODES,
} from '@app/specs/browse-guard.spec';
import { crashView, loadErrorClass, loadErrorView } from '../page-error';

const error = (code: number, url = 'https://shop.example.test:8443/cart', description = 'ERR_X') => ({ code, description, url, offlinePreset: false });

describe('page panels', () => {
  test('load-error-copy-by-class', () => {
    for (const code of [CERT_ERROR_CODE_RANGE.min, -202, -201, CERT_ERROR_CODE_RANGE.max, INSECURE_RESPONSE_ERROR_CODE]) {
      expect(loadErrorClass(code), String(code)).toBe('certificate');
    }
    for (const code of UNREACHABLE_ERROR_CODES) expect(loadErrorClass(code), String(code)).toBe('unreachable');
    for (const code of OFFLINE_ERROR_CODES) expect(loadErrorClass(code), String(code)).toBe('offline');
    for (const code of [-2, -199, -300, -310, -500, -1]) expect(loadErrorClass(code), String(code)).toBe('generic');

    const refused = loadErrorView(error(-102, 'http://127.0.0.1:4100/x', 'ERR_CONNECTION_REFUSED'), false);
    expect(refused).toMatchObject({ errorClass: 'unreachable', title: 'The connection was refused', detail: 'ERR_CONNECTION_REFUSED' });
    expect(refused.message).toMatch(/^127\.0\.0\.1:4100 refused to connect\./);
    expect(loadErrorView(error(-105, 'https://nowhere.test/'), false).message).toContain('nowhere.test');
    expect(loadErrorView(error(-118), false).message).toContain('took too long');

    for (const [code, errorClass] of [
      [-202, 'certificate'],
      [-106, 'offline'],
      [-20, 'generic'],
    ] as const) {
      const view = loadErrorView(error(code), true);
      expect(view.errorClass).toBe(errorClass);
      expect(view.title).toBe(LOAD_ERROR_TITLES[errorClass]);
      expect(view.message, String(code)).toContain('shop.example.test:8443');
    }
    // A URL without a host still reads naturally.
    expect(loadErrorView(error(-20, ''), false).message).toContain('this site');

    const crash = crashView('https://a.test/x');
    // `render-process-gone` says nothing about how far the request got: no path, and no word about it.
    expect(crash).toEqual({ title: CRASH_TITLE, message: 'Something went wrong while showing a.test. Reload to try again.' });
  });

  test('load-error-names-the-failed-step', () => {
    for (const [code, stop] of Object.entries(LOAD_ERROR_STOPS)) {
      for (const url of ['https://shop.example.test:8443/cart', 'http://127.0.0.1:9/', 'nonsense', 'https://例え.テスト/']) {
        const view = loadErrorView(error(Number(code), url), true);
        const text = [view.title, view.message, ...(view.path ?? []).map((step) => step.note)].join(' ');
        expect(text, code).not.toMatch(/[{}]/);
        expect(view.message, code).toMatch(/^(\p{Lu}|frost|shop|127|xn--)/u);
        if (stop.failed === undefined) {
          expect(view.path, code).toBeNull();
          continue;
        }
        const failed = LOAD_STEPS.indexOf(stop.failed.step);
        expect(view.path!.map((step) => step.step)).toEqual([...LOAD_STEPS]);
        const before = failed > 0 && stop.addressSkipped !== undefined ? ['skipped', 'passed'] : ['passed', 'passed'];
        expect(view.path!.map((step) => step.state), code).toEqual([...before.slice(0, failed), 'failed', 'skipped', 'skipped'].slice(0, 3));
      }
    }
    const port = loadErrorView(error(-312, 'http://127.0.0.1:9/', 'ERR_UNSAFE_PORT'), false);
    expect(port.title).toBe('Port 9 can’t be opened');
    expect(port.message).toContain('Nothing was sent to 127.0.0.1.');
    expect(port.path!.map((step) => step.note)).toEqual(['Port 9 is blocked', 'Not tried', 'Not requested']);
    // A proxy looks the name up itself, so the address did not pass here.
    expect(loadErrorView(error(-130), false).path!.map((step) => step.state)).toEqual(['skipped', 'failed', 'skipped']);
  });

  test('offline-is-said-of-the-load-or-of-the-preset', () => {
    // The code says this load had no connection: not that the device has no network, nor which steps ran.
    const view = loadErrorView(error(-106), false);
    expect(view).toMatchObject({ errorClass: 'offline', path: null, title: LOAD_ERROR_TITLES.offline });
    expect(view.message).toContain('shop.example.test:8443');
    expect(`${view.title} ${view.message}`).not.toMatch(/you’re offline|isn’t connected|not connected/i);
    // frost's own Offline preset gives the same code on a connected device: the panel names the setting.
    const preset = loadErrorView({ ...error(-106), offlinePreset: true }, true);
    expect(preset).toMatchObject({ errorClass: 'offline', path: null, title: OFFLINE_PRESET_ERROR.title, actions: ['retry', 'back'] });
    expect(preset.message).toContain('Render menu');
    // It was so for that load; the setting can be another one by now, so nothing says how it is set.
    expect(`${preset.title} ${preset.message}`).toMatch(/was set to Offline/);
    expect(`${preset.title} ${preset.message}`).not.toMatch(/is set to|stops /);
    // The device can be without a connection too, and Chromium may not have confirmed the preset: the cause stays open.
    expect(preset.message).toMatch(/may be why/);
    // Only that code: the preset explains no other failure.
    expect(loadErrorView({ ...error(-102), offlinePreset: true }, false)).toEqual(loadErrorView(error(-102), false));
  });

  test('load-error-copy-stays-within-the-code', () => {
    // `net_error_list.h`: -109 only usually is no route; -337 doesn't show that an answer came; -379 doesn't
    // show an empty body; -324 is no data at all; -501 is not always the certificate.
    expect(loadErrorView(error(-109), false).message).toMatch(/usually/i);
    expect(loadErrorView(error(-109), false).path![1]!.note).toBe('Unreachable');
    expect(loadErrorView(error(-337), false)).toMatchObject({ path: null });
    expect(loadErrorView(error(-337), false).message).not.toMatch(/answer/);
    expect(loadErrorView(error(-379), false).message).not.toMatch(/no page of its own|empty/);
    expect(loadErrorView(error(-324), false).message).toContain('without sending any data');
    expect(loadErrorView(error(-501), false).message).not.toMatch(/certificate/);
  });

  test('load-error-unknown-code-claims-no-step', () => {
    for (const code of [-2, -20, -999]) {
      const view = loadErrorView(error(code), false);
      expect(view.path, String(code)).toBeNull();
      expect(view.title).toBe(LOAD_ERROR_TITLES.generic);
      expect(view.message).toBe('Something went wrong while loading shop.example.test:8443.');
    }
    // A timeout can happen at any step.
    expect(loadErrorView(error(-7), false).path).toBeNull();
  });

  test('load-error-main-action-fits-the-cause', () => {
    for (const code of [-312, -105, -108, -300]) expect(loadErrorView(error(code), true).actions, String(code)).toEqual(['edit', 'retry', 'back']);
    for (const code of [-118, -102]) expect(loadErrorView(error(code), true).actions, String(code)).toEqual(['retry', 'edit', 'back']);
    for (const code of [-7, -106, -324, -337, -20]) expect(loadErrorView(error(code), true).actions, String(code)).toEqual(['retry', 'back']);
  });

  test('cert-error-offers-no-proceed', () => {
    for (const code of [-299, -210, -206, -202, -201, -200, -501]) {
      const view = loadErrorView(error(code), false);
      expect(view.actions, String(code)).toEqual(['retry']);
      expect(loadErrorView(error(code), true).actions, String(code)).toEqual(['retry', 'back']);
      expect(view.title).toBe(LOAD_ERROR_TITLES.certificate);
      expect(view.path!.map((step) => step.state)).toEqual(['passed', 'failed', 'skipped']);
      expect(view.message.endsWith(CERT_ERROR_WARNING), String(code)).toBe(true);
      expect(view.message).not.toMatch(/proceed|continue|anyway|ignore|accept|http:/i);
    }
    // Whatever failed, the only actions there are.
    for (let code = -1; code >= -900; code -= 1) {
      for (const action of loadErrorView(error(code), true).actions) expect(['edit', 'retry', 'back']).toContain(action);
    }
  });
});
