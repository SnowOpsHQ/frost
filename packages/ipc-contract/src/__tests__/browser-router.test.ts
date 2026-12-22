// Spec: specs/browser.spec.ts (WATCH_TIMEOUT_MS, schemas; PopupRenderMenuInputSchema / PopupRenderMenuResultSchema),
// specs/browser-menu.spec.ts (POPUP_RENDER_MENU_MAX_COORDINATE), specs/ipc-sender.spec.ts
// Acceptance: specs/browser-chrome.feature.md (Router), specs/tabs.feature.md (Router),
// specs/permissions.feature.md (Router), specs/seo-panels.feature.md (Router)
import { TRPCError } from '@trpc/server';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { POPUP_RENDER_MENU_MAX_COORDINATE } from '@app/specs/browser-menu.spec';
import { ADDRESS_INPUT_MAX_LENGTH, WATCH_TIMEOUT_MS, type BrowserState, type PopupRenderMenuInput, type PopupRenderMenuResult } from '@app/specs/browser.spec';
import { IPC_SENDER_ERROR_CODE } from '@app/specs/ipc-sender.spec';
import { IPC_INTERNAL_ERROR_CODE } from '@app/specs/ipc-transport.spec';
import { APP_ORIGIN } from '@app/specs/security-policy.spec';
import { appRouter, createSenderPolicy, type BrowserService, type IpcContext } from '../index';
import { createIpcRequestHandler } from '../transport/main';

const WINDOW_ID = 7;
const PROMPT_ID = '0f8b2f63-3b7e-4b0e-9d43-7f1f0d6f2a11';

function stateAt(version: number): BrowserState {
  return {
    version,
    tabs: [{ id: 1, url: 'https://example.com/', title: 'Example', loading: false, canGoBack: false, canGoForward: false, error: null, crashed: false, unresponsive: false, permissionPrompt: null, fullscreen: null, zoom: 1, auditVersion: 0, documentSeq: 0, highlight: 'off', highlightPhrase: null, renderProfile: null, tabOverrides: { cssDisabled: false, cookiesDisabled: false, geolocation: null }, loadedUnderOverrides: false, overridesRevision: 0, overridesStatus: 'active' }],
    activeTabId: 1,
    focusAddressBarSeq: 0,
    toggleSidebarSeq: 0,
    commandPalette: { seq: 0, returnFocus: 'chrome' },
    notice: null,
  };
}

function fakeService(version = 3) {
  let current = stateAt(version);
  let release: ((state: BrowserState) => void) | undefined;
  const service = {
    navigate: vi.fn((input: string) => input.trim() !== ''),
    newTab: vi.fn((): number | null => 2),
    closeTab: vi.fn((tabId: number) => tabId === 1),
    activateTab: vi.fn((tabId: number) => tabId === 1),
    openBackgroundTab: vi.fn((url: string): number | null => (url.startsWith('https:') ? 5 : null)),
    back: vi.fn(),
    forward: vi.fn(),
    reload: vi.fn(),
    stop: vi.fn(),
    setPageBounds: vi.fn(),
    answerPermission: vi.fn((promptId: string, _decision: 'allow' | 'block' | 'dismiss') => promptId === PROMPT_ID),
    // The command palette's (palette-router.test.ts).
    runPageCommand: vi.fn((_command: string) => undefined),
    focusPage: vi.fn(() => true),
    clearBrowsingData: vi.fn(() => undefined),
    setRenderProfile: vi.fn((tabId: number) => tabId === 1),
    clearRenderProfile: vi.fn((tabId: number) => tabId === 1),
    openTool: vi.fn((_tool: string) => ({ status: 'refused', reason: 'no-page' }) as const),
    // The Browser menu's popup (browser-menu.spec.ts).
    popupRenderMenu: vi.fn(async (_at: PopupRenderMenuInput): Promise<PopupRenderMenuResult> => ({ custom: false })),
    getState: vi.fn(() => current),
    watch: vi.fn(
      (_since: number, _signal?: AbortSignal) =>
        new Promise<BrowserState>((resolve) => {
          release = resolve;
        }),
    ),
  } satisfies BrowserService;
  return {
    service,
    setState: (next: BrowserState) => {
      current = next;
    },
    /** Resolves the pending service watch, as a state change would. */
    change: (next: BrowserState) => {
      current = next;
      release?.(next);
    },
  };
}

function ctxFor(browser: BrowserService | undefined, origin: string = APP_ORIGIN): IpcContext {
  return {
    sender: { origin, live: true, windowId: WINDOW_ID, isWindowContents: true, isMainFrame: true },
    policy: createSenderPolicy({ knownWindowIds: new Set([WINDOW_ID]) }),
    services: browser === undefined ? {} : { browser },
  };
}

/** `appRouter.browser.<name>` through a caller, as a plain function. */
function procedure(ctx: IpcContext, name: string): (input?: unknown) => Promise<unknown> {
  const caller = appRouter.createCaller(ctx) as unknown as { browser: Record<string, (input?: unknown) => Promise<unknown>> };
  const fn = caller.browser[name];
  if (!fn) throw new Error(`no browser.${name}`);
  return fn;
}

async function errorOf(run: Promise<unknown>): Promise<TRPCError> {
  const error = await run.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(TRPCError);
  return error as TRPCError;
}

const VALID_INPUT: Record<string, unknown> = {
  navigate: { input: 'example.com' },
  newTab: undefined,
  closeTab: { tabId: 1 },
  activateTab: { tabId: 1 },
  openBackgroundTab: { url: 'https://example.com/a' },
  back: undefined,
  forward: undefined,
  reload: undefined,
  stop: undefined,
  setPageBounds: { x: 0, y: 48, width: 1280, height: 720 },
  watch: { sinceVersion: 0 },
  answerPermission: { promptId: PROMPT_ID, decision: 'allow' },
  // The command palette's (palette-router.test.ts).
  pageCommand: { command: 'zoom-in' },
  focusPage: undefined,
  clearBrowsingData: undefined,
  setRenderProfile: { tabId: 1, profile: { device: 'phone', userAgent: 'mobile', customUserAgent: '', network: 'none', javascriptDisabled: false, cacheDisabled: false }, pin: false },
  clearRenderProfile: { tabId: 1 },
  openTool: { tool: 'rich-results', page: { tabId: 1, documentSeq: 1, url: 'https://example.com/' } },
  popupRenderMenu: { x: 120, y: 96 },
};
const BROWSER_PROCEDURES = Object.keys(VALID_INPUT);

describe('browser router', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // specs/audit-summary.feature.md (IPC)
  test('audit-summary-on-the-wire', async () => {
    const auditSummary = { toFix: 3, counts: { error: 1, warning: 2, info: 4 }, worst: 'error' as const, auditedAt: 5 };
    const fake = fakeService();
    const watch = () => procedure(ctxFor(fake.service), 'watch')({ sinceVersion: 0 });
    const withSummary = (summary: unknown) => fake.setState({ ...stateAt(4), tabs: [{ ...stateAt(4).tabs[0]!, auditSummary: summary as typeof auditSummary }] });
    withSummary(auditSummary);
    await expect(watch()).resolves.toMatchObject({ tabs: [{ auditSummary }] });
    for (const bad of [{ ...auditSummary, title: 'Page text' }, { ...auditSummary, toFix: -1 }, { ...auditSummary, worst: 'awful' }]) {
      withSummary(bad);
      await errorOf(watch());
    }
  });

  test('browser-procedures-reject-foreign-sender-first', async () => {
    const paths = Object.keys(appRouter._def.procedures).filter((p) => p.startsWith('browser.'));
    expect(paths.sort()).toEqual(BROWSER_PROCEDURES.map((n) => `browser.${n}`).sort());
    for (const name of BROWSER_PROCEDURES) {
      const { service } = fakeService();
      const foreign = ctxFor(service, 'https://evil.com');
      // Malformed input too: the sender check runs before input parsing.
      for (const input of [VALID_INPUT[name], { bogus: true }, 42]) {
        const error = await errorOf(procedure(foreign, name)(input));
        expect(error.code, name).toBe(IPC_SENDER_ERROR_CODE);
      }
      for (const fn of Object.values(service)) expect(fn, name).not.toHaveBeenCalled();
    }
  });

  test('browser-procedures-validate-input', async () => {
    const malformed: Record<string, unknown[]> = {
      navigate: [undefined, 'example.com', { input: 1 }, { input: 'a', extra: 1 }, { input: 'x'.repeat(ADDRESS_INPUT_MAX_LENGTH + 1) }],
      setPageBounds: [
        undefined,
        { x: 0, y: 0, width: 1 },
        { x: 0, y: 0, width: Number.NaN, height: 1 },
        { x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 1 },
        { x: '0', y: 0, width: 1, height: 1 },
        { x: 0, y: 0, width: 1, height: 1, z: 1 },
      ],
      watch: [undefined, { sinceVersion: -1 }, { sinceVersion: 1.5 }, { sinceVersion: '1' }, { sinceVersion: 1, extra: true }],
      openBackgroundTab: [undefined, 'https://example.com/', {}, { url: '' }, { url: 1 }, { url: 'https://example.com/', extra: true }, { url: `https://example.com/${'x'.repeat(ADDRESS_INPUT_MAX_LENGTH)}` }],
      // Only the point, in window content px: no tab id, no menu content, nothing out of range.
      popupRenderMenu: [
        undefined,
        {},
        { x: 1 },
        { x: -1, y: 0 },
        { x: 0, y: -0.5 },
        { x: POPUP_RENDER_MENU_MAX_COORDINATE + 1, y: 0 },
        { x: 0, y: Number.NaN },
        { x: Number.POSITIVE_INFINITY, y: 0 },
        { x: '1', y: 1 },
        { x: 1, y: 1, tabId: 1 },
        { x: 1, y: 1, items: [] },
      ],
    };
    for (const [name, inputs] of Object.entries(malformed)) {
      for (const input of inputs) {
        const { service } = fakeService();
        const error = await errorOf(procedure(ctxFor(service), name)(input));
        expect(error.code, `${name} ${String(JSON.stringify(input))}`).toBe('BAD_REQUEST');
        for (const fn of Object.values(service)) expect(fn).not.toHaveBeenCalled();
      }
    }
    // An address of exactly the maximum length is accepted.
    const { service } = fakeService();
    await procedure(ctxFor(service), 'navigate')({ input: 'x'.repeat(ADDRESS_INPUT_MAX_LENGTH) });
    expect(service.navigate).toHaveBeenCalledTimes(1);
  });

  test('browser-procedures-call-service', async () => {
    const { service } = fakeService();
    const ctx = ctxFor(service);
    await procedure(ctx, 'navigate')({ input: 'example.com' });
    expect(service.navigate).toHaveBeenCalledExactlyOnceWith('example.com');
    for (const name of ['back', 'forward', 'reload', 'stop'] as const) {
      await procedure(ctx, name)();
      expect(service[name], name).toHaveBeenCalledTimes(1);
    }
    await procedure(ctx, 'setPageBounds')({ x: 0.5, y: 48, width: 1280, height: 720 });
    expect(service.setPageBounds).toHaveBeenCalledExactlyOnceWith({ x: 0.5, y: 48, width: 1280, height: 720 });
  });

  test('popup-render-menu-calls-service-with-the-point', async () => {
    const { service } = fakeService();
    const ctx = ctxFor(service);
    await expect(procedure(ctx, 'popupRenderMenu')({ x: 120.5, y: 96 })).resolves.toEqual({ custom: false });
    expect(service.popupRenderMenu).toHaveBeenLastCalledWith({ x: 120.5, y: 96 });
    // The bounds are inclusive.
    await procedure(ctx, 'popupRenderMenu')({ x: 0, y: POPUP_RENDER_MENU_MAX_COORDINATE });
    expect(service.popupRenderMenu).toHaveBeenLastCalledWith({ x: 0, y: POPUP_RENDER_MENU_MAX_COORDINATE });
    // A Custom… item chosen: the chrome is told, to focus the custom field.
    service.popupRenderMenu.mockResolvedValueOnce({ custom: true });
    await expect(procedure(ctx, 'popupRenderMenu')({ x: 1, y: 1 })).resolves.toEqual({ custom: true });
    // The result is checked too: anything but `{ custom }` is an internal error.
    service.popupRenderMenu.mockResolvedValueOnce({ custom: true, tabId: 4 } as unknown as PopupRenderMenuResult);
    expect((await errorOf(procedure(ctx, 'popupRenderMenu')({ x: 1, y: 1 }))).code).toBe('INTERNAL_SERVER_ERROR');
  });

  test('navigate-reports-whether-it-navigated', async () => {
    const { service } = fakeService();
    await expect(procedure(ctxFor(service), 'navigate')({ input: 'example.com' })).resolves.toBe(true);
    await expect(procedure(ctxFor(service), 'navigate')({ input: '   ' })).resolves.toBe(false);
  });

  test('tab-procedures-validate-tab-id', async () => {
    const malformed = [
      undefined,
      1,
      {},
      { tabId: 0 },
      { tabId: -1 },
      { tabId: 1.5 },
      { tabId: '1' },
      { tabId: Number.MAX_SAFE_INTEGER + 1 },
      { tabId: Number.NaN },
      { tabId: 1, extra: true },
      { id: 1 },
    ];
    // keepFocus is closeTab's only, and only `true` (the tablist's Delete).
    const keepFocus = { closeTab: [{ tabId: 1, keepFocus: false }, { tabId: 1, keepFocus: 'yes' }, { tabId: 1, keepFocus: 1 }], activateTab: [{ tabId: 1, keepFocus: true }] };
    for (const name of ['closeTab', 'activateTab'] as const) {
      for (const input of [...malformed, ...keepFocus[name]]) {
        const { service } = fakeService();
        const error = await errorOf(procedure(ctxFor(service), name)(input));
        expect(error.code, `${name} ${String(JSON.stringify(input))}`).toBe('BAD_REQUEST');
        for (const fn of Object.values(service)) expect(fn).not.toHaveBeenCalled();
      }
    }
  });

  test('tab-procedures-call-service', async () => {
    const { service } = fakeService();
    const ctx = ctxFor(service);
    await expect(procedure(ctx, 'newTab')()).resolves.toBe(2);
    expect(service.newTab).toHaveBeenCalledTimes(1);
    service.newTab.mockReturnValueOnce(null);
    await expect(procedure(ctx, 'newTab')()).resolves.toBeNull();

    await expect(procedure(ctx, 'activateTab')({ tabId: 1 })).resolves.toBe(true);
    expect(service.activateTab).toHaveBeenLastCalledWith(1);
    await expect(procedure(ctx, 'closeTab')({ tabId: 1 })).resolves.toBe(true);
    expect(service.closeTab).toHaveBeenLastCalledWith(1, false);
    await expect(procedure(ctx, 'closeTab')({ tabId: 1, keepFocus: true })).resolves.toBe(true);
    expect(service.closeTab).toHaveBeenLastCalledWith(1, true);
    // An id that names no open tab is the service's no-op: `false`, not an error.
    await expect(procedure(ctx, 'activateTab')({ tabId: 99 })).resolves.toBe(false);
    expect(service.activateTab).toHaveBeenLastCalledWith(99);
    await expect(procedure(ctx, 'closeTab')({ tabId: 99 })).resolves.toBe(false);
    expect(service.closeTab).toHaveBeenLastCalledWith(99, false);
  });

  test('open-background-tab-calls-service', async () => {
    const { service } = fakeService();
    const ctx = ctxFor(service);
    await expect(procedure(ctx, 'openBackgroundTab')({ url: 'https://example.com/a' })).resolves.toBe(5);
    expect(service.openBackgroundTab).toHaveBeenLastCalledWith('https://example.com/a', false);
    // The service decides what opens (http(s) only): anything else answers null.
    await expect(procedure(ctx, 'openBackgroundTab')({ url: 'javascript:alert(1)' })).resolves.toBeNull();
    expect(service.openBackgroundTab).toHaveBeenLastCalledWith('javascript:alert(1)', false);
  });

  test('missing-browser-service-is-internal-error', async () => {
    for (const name of BROWSER_PROCEDURES) {
      const error = await errorOf(procedure(ctxFor(undefined), name)(VALID_INPUT[name]));
      expect(error.code, name).toBe(IPC_INTERNAL_ERROR_CODE);
    }
  });
});

describe('browser.answerPermission', () => {
  test('answer-permission-enforces-sender', async () => {
    for (const origin of ['https://evil.com', 'http://127.0.0.1:8080', 'null']) {
      const { service } = fakeService();
      const error = await errorOf(procedure(ctxFor(service, origin), 'answerPermission')({ promptId: PROMPT_ID, decision: 'allow' }));
      expect(error.code, origin).toBe(IPC_SENDER_ERROR_CODE);
      expect(service.answerPermission).not.toHaveBeenCalled();
    }
  });

  test('answer-permission-validates-input', async () => {
    const malformed = [
      undefined,
      PROMPT_ID,
      {},
      { promptId: PROMPT_ID },
      { decision: 'allow' },
      { promptId: 'prompt-1', decision: 'allow' },
      { promptId: '', decision: 'allow' },
      { promptId: `${PROMPT_ID} `, decision: 'allow' },
      { promptId: 1, decision: 'allow' },
      { promptId: PROMPT_ID, decision: 'grant' },
      { promptId: PROMPT_ID, decision: 'ALLOW' },
      { promptId: PROMPT_ID, decision: true },
      { promptId: PROMPT_ID, decision: 'allow', tabId: 1 },
    ];
    for (const input of malformed) {
      const { service } = fakeService();
      const error = await errorOf(procedure(ctxFor(service), 'answerPermission')(input));
      expect(error.code, String(JSON.stringify(input))).toBe('BAD_REQUEST');
      for (const fn of Object.values(service)) expect(fn).not.toHaveBeenCalled();
    }
  });

  test('answer-permission-calls-service', async () => {
    const { service } = fakeService();
    const ctx = ctxFor(service);
    for (const decision of ['allow', 'block', 'dismiss'] as const) {
      await expect(procedure(ctx, 'answerPermission')({ promptId: PROMPT_ID, decision }), decision).resolves.toBe(true);
      expect(service.answerPermission).toHaveBeenLastCalledWith(PROMPT_ID, decision);
    }
    // A stale or unknown (well-formed) id is the service's no-op: `false`, not an error.
    const stale = crypto.randomUUID();
    await expect(procedure(ctx, 'answerPermission')({ promptId: stale, decision: 'allow' })).resolves.toBe(false);
    expect(service.answerPermission).toHaveBeenLastCalledWith(stale, 'allow');
  });
});

describe('browser.watch', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test('watch-returns-immediately-when-newer', async () => {
    const { service } = fakeService(3);
    await expect(procedure(ctxFor(service), 'watch')({ sinceVersion: 2 })).resolves.toEqual(stateAt(3));
    await expect(procedure(ctxFor(service), 'watch')({ sinceVersion: 0 })).resolves.toEqual(stateAt(3));
    expect(service.watch).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  test('watch-resolves-on-version-change', async () => {
    const fake = fakeService(3);
    const pending = procedure(ctxFor(fake.service), 'watch')({ sinceVersion: 3 });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fake.service.watch).toHaveBeenCalledTimes(1);
    expect(fake.service.watch.mock.calls[0]?.[0]).toBe(3);
    fake.change(stateAt(4));
    await expect(pending).resolves.toEqual(stateAt(4));
    // The timeout is cleared and the service's watcher released.
    expect(vi.getTimerCount()).toBe(0);
    expect(fake.service.watch.mock.calls[0]?.[1]?.aborted).toBe(true);
  });

  test('watch-times-out-with-current-state', async () => {
    const fake = fakeService(3);
    let result: unknown;
    const pending = procedure(ctxFor(fake.service), 'watch')({ sinceVersion: 3 }).then((state) => {
      result = state;
    });
    await vi.advanceTimersByTimeAsync(WATCH_TIMEOUT_MS - 1);
    expect(result).toBeUndefined();
    // The state may have changed without the service's watch resolving (e.g. a missed wake-up):
    // the timeout answers with whatever is current then, not the state at call time.
    const later = { ...stateAt(3), tabs: [{ ...stateAt(3).tabs[0]!, title: 'Changed later' }] };
    fake.setState(later);
    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(result).toEqual(later);
    expect(result).not.toEqual(stateAt(3));
    expect(fake.service.watch.mock.calls[0]?.[1]?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('watch-clamps-future-version-in-router', async () => {
    const fake = fakeService(3);
    const pending = procedure(ctxFor(fake.service), 'watch')({ sinceVersion: 1_000_000 });
    await vi.advanceTimersByTimeAsync(0);
    expect(fake.service.watch).toHaveBeenCalledTimes(1);
    expect(fake.service.watch.mock.calls[0]?.[0]).toBe(3);
    fake.change(stateAt(4));
    await expect(pending).resolves.toEqual(stateAt(4));
  });
});

describe('transport carries the browser service', () => {
  test('browser-procedures-call-service-over-transport', async () => {
    const { service } = fakeService(3);
    const sender = { id: 1, mainFrame: { frameTreeNodeId: 100 }, isDestroyed: () => false };
    const senderFrame = { origin: APP_ORIGIN, frameTreeNodeId: 100, parent: null, detached: false, isDestroyed: () => false };
    const window = { id: WINDOW_ID, webContents: sender, isDestroyed: () => false };
    const handle = createIpcRequestHandler({
      router: appRouter,
      policy: createSenderPolicy({ knownWindowIds: new Set([WINDOW_ID]) }),
      fromWebContents: () => window,
      services: { browser: service },
    });
    expect(await handle({ sender, senderFrame }, { id: 1, type: 'query', path: 'browser.watch', input: { sinceVersion: 0 } })).toEqual({
      id: 1,
      result: { data: stateAt(3) },
    });
    expect(await handle({ sender, senderFrame }, { type: 'mutation', path: 'browser.navigate', input: { input: 'example.com' } })).toStrictEqual({
      result: { data: true },
    });
    // Other mutations answer `null` (never `undefined`, which a structured clone might drop).
    expect(await handle({ sender, senderFrame }, { type: 'mutation', path: 'browser.stop' })).toStrictEqual({ result: { data: null } });
    expect(service.navigate).toHaveBeenCalledExactlyOnceWith('example.com');
  });
});
