// Spec: specs/page-ref.spec.ts (PAGE_SEND_PROCEDURES, PageRef, samePage), specs/page-ref.schema.ts (PageRefSchema)
// Acceptance: specs/page-ref.feature.md (What sends page data, and its check)
import { describe, expect, test, vi } from 'vitest';
import { PAGE_SEND_PROCEDURES, pageRefOf, samePage, type PageRef, type PageSendProcedure } from '@app/specs/page-ref.spec';
import { APP_ORIGIN } from '@app/specs/security-policy.spec';
import { appRouter, createSenderPolicy, type IpcContext } from '../index';
import { browserShowing, PAGE } from './page-fixture';

/** Each procedure's service call, what else its input takes, and what it answers when the page is another one. */
const SENDS: Readonly<Record<PageSendProcedure, { readonly service: string; readonly call: string; readonly input: object; /** The service's own answer, where it isn't `sent`. */ readonly answer?: unknown; readonly sent: unknown; readonly refused: unknown }>> = {
  'browser.openTool': { service: 'browser', call: 'openTool', input: { tool: 'archive', agreed: { tool: 'archive', site: 'www.example.com', query: true } }, sent: { status: 'opened', tabId: 4 }, refused: { status: 'refused', reason: 'page-changed' } },
  'serp.openDestination': { service: 'serp', call: 'openDestination', input: { destination: 'perplexity', engine: 'google', query: 'tea' }, sent: { status: 'opened', tabId: 4 }, refused: { status: 'refused', reason: 'search-changed' } },
  'serp.runProbes': { service: 'serp', call: 'runProbes', input: {}, answer: true, sent: 'started', refused: 'page-changed' },
  'checks.checkLinks': { service: 'checks', call: 'checkLinks', input: {}, answer: true, sent: 'started', refused: 'page-changed' },
  'checks.checkSitemaps': { service: 'checks', call: 'checkSitemaps', input: {}, answer: true, sent: 'started', refused: 'page-changed' },
  'checks.checkHreflang': { service: 'checks', call: 'checkHreflang', input: {}, answer: true, sent: 'started', refused: 'page-changed' },
  'javascript.refetchServed': { service: 'javascript', call: 'refetchServed', input: {}, answer: true, sent: 'started', refused: 'page-changed' },
  'aiChecks.checkNow': { service: 'aiChecks', call: 'checkNow', input: {}, answer: true, sent: 'started', refused: 'page-changed' },
  'gsc.inspect': { service: 'gsc', call: 'inspect', input: {}, sent: { status: 'unavailable', reason: 'quota' }, refused: { status: 'page-changed' } },
  'agent.send': { service: 'agent', call: 'send', input: { chatId: null, skillId: 'audit-this-page' }, sent: 'started', refused: 'page-changed' },
};

function run(path: PageSendProcedure, shown: ReturnType<typeof browserShowing> | undefined, page: unknown, serve?: () => unknown) {
  const { service, call, input, sent, answer = sent } = SENDS[path];
  const send = vi.fn(serve ?? (() => answer));
  const pageChanged = vi.fn();
  const services = { ...(shown ? { browser: shown } : {}), [service]: { ...(service === 'browser' ? shown : {}), [call]: send, ...(service === 'agent' ? { pageChanged } : {}) } } as unknown as IpcContext['services'];
  const ctx: IpcContext = {
    sender: { origin: APP_ORIGIN, live: true, windowId: 7, isWindowContents: true, isMainFrame: true },
    policy: createSenderPolicy({ knownWindowIds: new Set([7]) }),
    services,
  };
  const [space, name] = path.split('.') as [string, string];
  const caller = appRouter.createCaller(ctx) as unknown as Record<string, Record<string, (input: unknown) => Promise<unknown>>>;
  return { send, pageChanged, answer: caller[space]![name]!({ ...input, ...(path === 'serp.openDestination' ? (page as object) : page === undefined ? {} : { page }) }) };
}

describe('page refs', () => {
  test('page-ref-names-tab-document-and-address', () => {
    const tab = { id: 1, documentSeq: 3, url: 'https://user:secret@www.example.com/article?q=1#part' };
    expect(pageRefOf(tab)).toEqual({ tabId: 1, documentSeq: 3, url: 'https://www.example.com/article?q=1' });
    expect(samePage(pageRefOf(tab), pageRefOf({ ...tab, url: 'https://www.example.com/article?q=1#other' }))).toBe(true);
    for (const other of [{ id: 2 }, { documentSeq: 4 }, { url: 'https://www.example.com/article' }, { url: 'https://www.example.com/article?q=2' }]) {
      expect(samePage(pageRefOf(tab), pageRefOf({ ...tab, ...other })), JSON.stringify(other)).toBe(false);
    }
    // A tab with no page is named too.
    expect(pageRefOf({ id: 5, documentSeq: 0, url: '' })).toEqual({ tabId: 5, documentSeq: 0, url: '' });
  });

  test('page-sends-refuse-another-page', async () => {
    for (const path of PAGE_SEND_PROCEDURES) {
      const { sent, refused } = SENDS[path];
      const same = run(path, browserShowing(), PAGE);
      await expect(same.answer, path).resolves.toEqual(sent);
      expect(same.send, path).toHaveBeenCalledTimes(1);
      expect(same.pageChanged, path).not.toHaveBeenCalled();
      const now: [string, PageRef][] = [
        ['a query was added', { ...PAGE, url: `${PAGE.url}?private=value` }],
        ['another address', { ...PAGE, url: 'https://www.example.com/account' }],
        ['the same address loaded again', { ...PAGE, documentSeq: PAGE.documentSeq + 1 }],
        ['the tab is gone', { ...PAGE, tabId: 2 }],
      ];
      for (const [what, page] of now) {
        const other = run(path, browserShowing(page), PAGE);
        await expect(other.answer, `${path}: ${what}`).resolves.toEqual(refused);
        expect(other.send, `${path}: ${what}`).not.toHaveBeenCalled();
        // A skill run has no answer of its own on screen: the panel's notice says it.
        expect(other.pageChanged, `${path}: ${what}`).toHaveBeenCalledTimes(path === 'agent.send' ? 1 : 0);
      }
      // Another tab is on screen. A skill is the exception: it works on its chat's tab, wherever that is.
      const behind = run(path, browserShowing(PAGE, { activeTabId: 9 }), PAGE);
      await expect(behind.answer, path).resolves.toEqual(path === 'agent.send' ? sent : refused);
      // Never without the page, nor with half of one (`serp.openDestination` names its parts itself: `serp-router.test.ts`).
      if (path === 'serp.openDestination') continue;
      for (const page of [undefined, PAGE.url, { tabId: 1, url: PAGE.url }, { ...PAGE, title: 'x' }]) {
        const bad = run(path, browserShowing(), page);
        await expect(bad.answer, path).rejects.toMatchObject({ code: 'BAD_REQUEST' });
        expect(bad.send, path).not.toHaveBeenCalled();
      }
      // Main's own state is missing: nothing goes out.
      if (path === 'browser.openTool') continue;
      const blind = run(path, undefined, PAGE);
      await expect(blind.answer, path).resolves.toEqual(refused);
      expect(blind.send, path).not.toHaveBeenCalled();
    }
  });

  test('skill-from-an-empty-tab-reaches-the-session', async () => {
    // A new tab as main has it (sequence 0, no address), and no tab at all (`null`): the session decides.
    const empty: PageRef = { tabId: 1, documentSeq: 0, url: '' };
    for (const page of [empty, null]) {
      const { send, answer } = run('agent.send', browserShowing(empty), page);
      await expect(answer).resolves.toBe('started');
      expect(send).toHaveBeenCalledExactlyOnceWith(null, { skillId: 'audit-this-page', page });
    }
  });

  test('page-send-waits-then-compares-again: the AI check gets a way to ask', async () => {
    const browser = browserShowing();
    const { send, answer } = run('aiChecks.checkNow', browser, PAGE);
    await answer;
    const still = (send.mock.calls[0] as unknown as [PageRef, boolean, () => boolean])[2];
    expect(still()).toBe(true);
    vi.mocked(browser.getState).mockReturnValue({ ...browser.getState(), activeTabId: 2 });
    expect(still()).toBe(false);
  });

  test('page-send-waits-then-compares-again: an AI check dropped meanwhile says why', async () => {
    for (const [moves, expected] of [[true, 'page-changed'], [false, 'not-started']] as const) {
      const browser = browserShowing();
      const { send, answer } = run('aiChecks.checkNow', browser, PAGE, () => {
        if (moves) vi.mocked(browser.getState).mockReturnValue({ ...browser.getState(), activeTabId: 2 });
        return false;
      });
      await expect(answer).resolves.toBe(expected);
      expect(send).toHaveBeenCalledOnce();
    }
  });
});
