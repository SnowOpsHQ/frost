// Acceptance: specs/seo-panels.feature.md (Page panel helpers)
import { describe, expect, test, vi } from 'vitest';
import type { PageLink } from '@app/seo-core';
import { createLinkSelection, destinationsUnchecked, linkGroups, linkMarkup, linkPath, relCount } from '../links-view';

const link = (href: string, changes: Partial<PageLink> = {}): PageLink => ({ href, scheme: /^[a-z]+:/.exec(href)?.[0] ?? '', rel: '', text: 'Text', kind: 'internal', target: null, ...changes });

describe('links view', () => {
  // specs/desktop-performance.feature.md — link-selection-regroup
  test('link-selection-regroup keeps the new subscription after the old one leaves', () => {
    const keep = vi.fn();
    const selection = createLinkSelection('a', keep);
    const first = vi.fn();
    const second = vi.fn();
    const other = vi.fn();
    const leave = selection.watch(['a', 'b']).subscribe(first);
    const group = selection.watch(['a', 'c']);
    const leaveGroup = group.subscribe(second);
    const leaveOther = selection.watch(['b']).subscribe(other);
    leave();
    expect(group.selected()).toBe('a');
    selection.select('c');
    expect(second).toHaveBeenCalledTimes(1);
    selection.select('b');
    expect(group.selected()).toBeNull();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(2);
    expect(other).toHaveBeenCalledTimes(1);
    leaveGroup();
    leaveOther();
    selection.select('a');
    expect(second).toHaveBeenCalledTimes(2);
    expect(other).toHaveBeenCalledTimes(1);
    expect(keep.mock.calls).toEqual([['c'], ['b'], ['a']]);
  });

  // specs/desktop-performance.feature.md — reuse-link-cells
  test('reuse-link-cells shares fixed markup outcomes across different pages', () => {
    for (const changes of [{}, { text: '' }, { relTruncated: true }, { scheme: 'javascript:' }] as const) {
      expect(linkMarkup(link('https://a.example/one', changes))).toBe(linkMarkup(link('https://b.example/two', changes)));
    }
  });

  test('links-group-by-site', () => {
    const home = link('https://kitchen.example/');
    const away = link('https://other.example:8443/a', { kind: 'external' });
    const guides = link('https://kitchen.example/guides/');
    const mail = link('mailto:a@b.example', { kind: 'other' });
    const last = link('https://last.example/', { kind: 'external' });
    const none = link('', { kind: 'other' });
    const groups = linkGroups([home, mail, away, guides, none, last]);
    expect(groups.map(({ title, links }) => [title, links])).toEqual([
      ['kitchen.example · 2 internal links', [home, guides]],
      ['other.example:8443 · 1 external link', [away]],
      ['last.example · 1 external link', [last]],
      ['Other links · 2', [mail, none]],
    ]);
    expect(linkGroups([])).toEqual([]);
  });

  test('link-path-not-address', () => {
    expect(linkPath('https://kitchen.example/guides/?a=1#top')).toBe('/guides/?a=1#top');
    expect(linkPath('https://kitchen.example')).toBe('/');
    expect(linkPath('mailto:a@b.example')).toBe('mailto:a@b.example');
    expect(linkPath('')).toBeNull();
  });

  test('link-markup-says-what-rules-found', () => {
    expect(linkMarkup(link('https://a.example/'))).toEqual({ status: 'pass', text: 'OK' });
    expect(linkMarkup(link('https://a.example/', { text: '' }))).toEqual({ status: 'warning', text: 'No text' });
    expect(linkMarkup(link('javascript:void(0)', { kind: 'other' }))).toEqual({ status: 'warning', text: 'Script URL' });
    expect(linkMarkup(link('javascript:void(0)', { text: '', kind: 'other' }))).toEqual({ status: 'warning', text: 'No text, script URL' });
    expect(linkMarkup(link('', { kind: 'other' }))).toEqual({ status: 'unchecked', text: 'No URL' });
    // No rule judges nofollow a fault: it is a notice about the page.
    expect(linkMarkup(link('https://a.example/', { rel: 'nofollow' }))).toEqual({ status: 'pass', text: 'OK' });
    // Its text, or its rel, was not read to its end: no fault, and not sound either. A script URL was read.
    const unread = { status: 'unchecked', text: 'Not read whole' };
    expect(linkMarkup(link('https://a.example/', { text: '', textTruncated: true }))).toEqual(unread);
    expect(linkMarkup(link('https://a.example/', { rel: 'nofollow', relTruncated: true }))).toEqual(unread);
    expect(linkMarkup(link('javascript:void(0)', { text: '', kind: 'other', textTruncated: true }))).toEqual({ status: 'warning', text: 'Script URL' });
    expect(linkMarkup(link('', { text: '', kind: 'other', textTruncated: true }))).toEqual({ status: 'unchecked', text: 'No URL' });
  });

  test('rel-count-of-a-cut-rel', () => {
    const [plain, followed] = [link('https://a.example/', { rel: 'nofollow' }), link('https://a.example/')];
    expect([relCount([plain, followed], 'nofollow', 1), relCount([plain, followed], 'followed', 1)]).toEqual(['1', '1']);
    const cut = link('https://a.example/', { rel: 'noopener', relTruncated: true });
    expect([relCount([plain, cut], 'nofollow', 1), relCount([plain, cut], 'ugc', 0), relCount([plain, cut], 'followed', 1)]).toEqual(['1+', '0+', 'up to 1']);
    // It says nofollow: it has it, and is not followed whatever comes after.
    const known = link('https://a.example/', { rel: 'nofollow', relTruncated: true });
    expect([relCount([known], 'nofollow', 1), relCount([known], 'sponsored', 0), relCount([known], 'followed', 0)]).toEqual(['1', '0+', '0']);
  });

  test('destinations-unchecked-are-counted', () => {
    const links = [link('https://a.example/x#one'), link('https://a.example/x#two'), link('mailto:a@b.example'), link('')];
    expect(destinationsUnchecked(links, links.length)).toBe('1 destination not checked');
    expect(destinationsUnchecked([...links, link('https://b.example/')], 5)).toBe('2 destinations not checked');
    expect(destinationsUnchecked(links, 1_100)).toBe('1 destination in the first 4 links not checked');
    expect(destinationsUnchecked([link(''), link('mailto:a@b.example')], 2)).toBe('No destinations to check');
    expect(destinationsUnchecked([], 0)).toBe('No destinations to check');
    expect(destinationsUnchecked([link(''), link('mailto:a@b.example')], 1_100)).toBe('No destinations to check in the first 2 links');
    expect(destinationsUnchecked([], 40)).toBe('Destinations not read');
    expect(destinationsUnchecked([link('mailto:a@b.example')], 1, true)).toBe('No destinations to check in the part read');
  });
});
