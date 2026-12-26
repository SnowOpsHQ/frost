import { linkTargetKey, relFlags, type PageLink } from '@app/seo-core';
import { LINK_REL_FLAGS, type LinkRelFilter } from '@app/specs/seo-sidebar.spec';
import type { StatusMarkStatus } from './components/StatusMark';
import { formatCount } from './seo-view';

// The Links panel's table (acceptance `seo-panels.feature.md`, Page panel helpers): the links by site,
// and what is known about each one's markup. Pure, from the audit's own list.

/** One watcher per group. A regroup can replace an id's listener before its previous group leaves. */
export function createLinkSelection(initial: string | null, save: (id: string | null) => void) {
  let openId = initial;
  const listeners = new Map<string, () => void>();
  return {
    watch(ids: readonly string[]) {
      return {
        selected: () => openId !== null && ids.includes(openId) ? openId : null,
        subscribe(notify: () => void) {
          for (const id of ids) listeners.set(id, notify);
          return () => {
            for (const id of ids) {
              if (listeners.get(id) === notify) listeners.delete(id);
            }
          };
        },
      };
    },
    select(next: string | null) {
      if (openId === next) return;
      const previous = openId;
      openId = next;
      save(next);
      const before = previous === null ? undefined : listeners.get(previous);
      const after = next === null ? undefined : listeners.get(next);
      before?.();
      if (before !== after) after?.();
    },
  };
}

function webUrl(href: string): URL | null {
  const url = URL.canParse(href) ? new URL(href) : null;
  return url && /^https?:$/.test(url.protocol) ? url : null;
}

export interface LinkGroup {
  /** The host, `''` for the links with no web address. */
  readonly key: string;
  readonly title: string;
  readonly links: readonly PageLink[];
}

/** `links` by site, in the order each first comes; the ones with no web address last. */
export function linkGroups(links: readonly PageLink[]): readonly LinkGroup[] {
  const sites = new Map<string, PageLink[]>();
  const others: PageLink[] = [];
  for (const link of links) {
    const host = webUrl(link.href)?.host;
    if (!host) others.push(link);
    else if (sites.has(host)) sites.get(host)!.push(link);
    else sites.set(host, [link]);
  }
  const groups = [...sites].map(([key, mine]) => ({ key, title: `${key} · ${formatCount(mine.length)} ${mine[0]!.kind} ${mine.length === 1 ? 'link' : 'links'}`, links: mine }));
  return others.length === 0 ? groups : [...groups, { key: '', title: `Other links · ${formatCount(others.length)}`, links: others }];
}

/** Where a link goes on its site; a link with no web address as written; `null` with no usable URL. */
export function linkPath(href: string): string | null {
  const url = webUrl(href);
  return url ? `${url.pathname}${url.search}${url.hash}` : href || null;
}

/** How many links a rel filter selects: one whose `rel` was cut may say more, so its flags are at least that many, and the followed ones at most. */
export function relCount(links: readonly PageLink[], rel: Exclude<LinkRelFilter, 'all'>, count: number): string {
  const more = links.some((link) => {
    const flags = relFlags(link);
    return link.relTruncated && (rel === 'followed' ? !LINK_REL_FLAGS.some((flag) => flags[flag]) : !flags[rel]);
  });
  return !more ? formatCount(count) : rel === 'followed' ? `up to ${formatCount(count)}` : `${formatCount(count)}+`;
}

// These fixed outcomes can be shared by any audit. Never put page text in this table.
export const LINK_MARKUP = {
  missingScript: { status: 'warning', text: 'No text, script URL' },
  missing: { status: 'warning', text: 'No text' },
  script: { status: 'warning', text: 'Script URL' },
  empty: { status: 'unchecked', text: 'No URL' },
  partial: { status: 'unchecked', text: 'Not read whole' },
  ok: { status: 'pass', text: 'OK' },
} as const satisfies Record<string, { status: StatusMarkStatus; text: string }>;

/** What frost's markup rules (`links-empty-anchor`, `links-javascript-href`) say about this one link: of one not read to its end only what was seen. */
export function linkMarkup(link: PageLink) {
  const missing = link.text === '' && !link.textTruncated;
  if (link.scheme === 'javascript:') return missing ? LINK_MARKUP.missingScript : LINK_MARKUP.script;
  if (missing) return LINK_MARKUP.missing;
  if (link.href === '') return LINK_MARKUP.empty;
  return link.textTruncated || link.relTruncated ? LINK_MARKUP.partial : LINK_MARKUP.ok;
}

/** Reuse the keys counted in the idle summary for every progress update on this audit. */
export function linkTargets(links: readonly PageLink[]): ReadonlyMap<PageLink, string | null> {
  return new Map(links.map((link) => [link, linkTargetKey(link.href)]));
}

/** `partial`: the page was read in part, so it may have more. How many web targets a check would ask (each once, as `planLinks` does), before one ran. */
export function destinationsUnchecked(links: readonly PageLink[], total: number, partial = false, targets = linkTargets(links)): string {
  const count = new Set([...targets.values()].filter((key) => key !== null)).size;
  if (links.length === 0 && total > 0) return 'Destinations not read';
  const scope = links.length < total ? ` in the first ${formatCount(links.length)} links` : partial ? ' in the part read' : '';
  if (count === 0) return `No destinations to check${scope}`;
  return `${formatCount(count)} ${count === 1 ? 'destination' : 'destinations'}${scope} not checked`;
}
