/**
 * The page a request is about (acceptance `page-ref.feature.md`): which tab, which document in it and
 * which address. Plain values and functions with no Zod, shared by the chrome (which names the page its
 * button, row or question was drawn for) and main (which compares it with the page that tab shows now).
 *
 * The chrome's view of a tab is a moment old: between a click, or an answered question, and main, the
 * tab can show another page. Main always sends what **it** reads from the tab, never the chrome's words,
 * so without this a yes about page A would send page B. A `PageRef` is therefore only ever compared.
 */
import { parseWebUrl } from './web-url.spec';

export interface PageRef {
  readonly tabId: number;
  /** `TabState.documentSeq`: a reload of the same address is another document. */
  readonly documentSeq: number;
  /** `pageRefUrl` of the tab's address. */
  readonly url: string;
}

/**
 * The longest address a `PageRef` carries: Chromium's own cap on a URL (`url::kMaxURLChars`), so a page
 * a tab can show can always be named.
 */
export const PAGE_REF_URL_MAX_LENGTH = 2_097_152;

/**
 * An address as pages are compared: without a user name, a password and the fragment, none of which is
 * ever sent to anyone. Moving to another `#section` is therefore the same page; a new query string is not.
 */
export function pageRefUrl(url: string): string {
  const parsed = parseWebUrl(url);
  if (!parsed) return url;
  parsed.username = '';
  parsed.password = '';
  parsed.hash = '';
  return parsed.href;
}

/** The page `tab` shows. */
export function pageRefOf(tab: { readonly id: number; readonly documentSeq: number; readonly url: string }): PageRef {
  return { tabId: tab.id, documentSeq: tab.documentSeq, url: pageRefUrl(tab.url) };
}

/** Whether two refs name one page: the same tab, document and address. */
export function samePage(a: PageRef, b: PageRef): boolean {
  return a.tabId === b.tabId && a.documentSeq === b.documentSeq && a.url === b.url;
}

/** Whether `now` is the page `named` tells of, by each part it names (`serp.openDestination` may leave some out for now). */
export function namesPage(named: { readonly tabId: number; readonly documentSeq?: number; readonly url?: string }, now: PageRef): boolean {
  return samePage({ tabId: named.tabId, documentSeq: named.documentSeq ?? now.documentSeq, url: named.url === undefined ? now.url : pageRefUrl(named.url) }, now);
}

/**
 * What a procedure that starts something about the page answers: `page-changed` (nothing was started) apart from any
 * other reason it could not start, so the control that asked can say it.
 */
export const PAGE_STARTS = ['started', 'not-started', 'page-changed'] as const;
export type PageStart = (typeof PAGE_STARTS)[number];
/** What the chrome says for `page-changed`: on the SEO Sheet for a button, in the status line for a palette command. */
export const PAGE_CHANGED_MESSAGE = 'Nothing sent: the page changed. Try again.' as const;

/**
 * Every procedure that sends something about the page on screen out of frost because the user asked:
 * each takes the page as `page` (`PageRefSchema`; `serp.openDestination` its parts by name) and does
 * nothing when that is not the page main has.
 * A new procedure of that kind belongs here; `page-sends-refuse-another-page` runs each of them.
 */
export const PAGE_SEND_PROCEDURES = [
  'browser.openTool',
  'serp.openDestination',
  'serp.runProbes',
  'checks.checkLinks',
  'checks.checkSitemaps',
  'checks.checkHreflang',
  'javascript.refetchServed',
  'aiChecks.checkNow',
  'gsc.inspect',
  'agent.send',
] as const;
export type PageSendProcedure = (typeof PAGE_SEND_PROCEDURES)[number];
