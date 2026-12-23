// Acceptance: specs/surface-parts.feature.md (The SEO Sheet's frame)
import { describe, expect, test } from 'vitest';
import { measureSnippet, type Finding, type SeoAudit } from '@app/seo-core';
import { SNAPSHOT_LIMITS } from '@app/specs/seo-limits.spec';
import { SEO_RULE_SPECS } from '@app/specs/seo-rules.spec';
import { audit as cleanAudit } from './ai-readiness-fixtures';
import { cutWords, onPageAnswers, sectionAnswer } from '../sheet-view';

/** A finding of `ruleId`, as the rule words it. */
function finding(ruleId: Finding['ruleId']): Finding {
  const rule = SEO_RULE_SPECS.find((spec) => spec.id === ruleId)!;
  return { ruleId, category: rule.category, severity: rule.severity, title: rule.title, why: '', fix: '', details: { facts: [], samples: [] } } as unknown as Finding;
}

const URL_ = 'https://kitchen.example/guide';
const TITLE = 'Cold-brew coffee at home: a simple guide';
const SHORT = 'How to make smooth cold-brew coffee at home: the ratio, the grind and steeping times.';
const MOBILE_CUT = 'How to make smooth cold-brew coffee at home: the ratio, the grind, steeping times and storage, with no special kit.';
const DESKTOP_CUT = `${MOBILE_CUT} It also covers which beans to buy, how long a jar keeps in the fridge and how to serve it.`;
const WIDE_TITLE = `${TITLE}, with every ratio and time you will ever need`;

function audit(changes: { page?: object; title?: string; description?: string; findings?: Finding['ruleId'][] } = {}): SeoAudit {
  const description = changes.description ?? SHORT;
  const title = changes.title ?? TITLE;
  const heading = (level: number) => ({ level, text: `H${level}`, imageOnly: false });
  return {
    ...cleanAudit(),
    url: URL_,
    findings: (changes.findings ?? []).map(finding),
    content: { snippet: measureSnippet(title, description) },
    indexability: { ...cleanAudit().indexability, robotsMeta: [] },
    page: {
      ...cleanAudit().page,
      url: URL_,
      canonical: URL_,
      robots: null,
      robotsTotal: 0,
      title: { text: title, length: title.length },
      description: { text: description, length: description.length },
      headings: [heading(1), heading(2), heading(3), heading(3), heading(2)],
      headingTotal: 5,
      wordCount: 440,
      textTruncated: false,
      partial: false,
      links: { analysed: 2, total: 2, internal: 2, external: 0, other: 0, nofollow: 0 },
      images: { analysed: 2, total: 2, missingAlt: 0 },
      ...changes.page,
    },
  } as unknown as SeoAudit;
}

describe('one-line answers', () => {
  test('section-answer-worst-first', () => {
    const answer = (...ids: Finding['ruleId'][]) => sectionAnswer(audit({ findings: ids }), ['title', 'meta-description'], 'All fits');
    expect(answer()).toEqual({ text: 'All fits', status: null });
    expect(answer('meta-description-missing')).toEqual({ text: 'No meta description', status: 'warning' });
    expect(answer('meta-description-missing', 'title-missing')).toEqual({ text: 'Page has no title and 1 more', status: 'error' });
    // A notice is not something to fix: counted, never marked.
    expect(answer('meta-description-too-short')).toEqual({ text: 'All fits · 1 notice', status: null });
    // Another section's findings are not this one's.
    expect(answer('h1-missing')).toEqual({ text: 'All fits', status: null });
  });

  test('section-answers-say-what-was-not-read', () => {
    const words = (a: SeoAudit) => Object.fromEntries(Object.entries(onPageAnswers(a)).map(([id, answer]) => [id, answer.text]));
    expect(words(audit())).toEqual({
      search: 'Title and description fit',
      headings: '1 H1, 2 H2, 2 H3',
      url: 'Canonical points to this page, robots not set',
      content: '440 words',
      links: '2 internal, 0 external',
      images: '2 images, none missing alt text',
    });
    expect(Object.values(onPageAnswers(audit())).every((answer) => answer.status === null)).toBe(true);

    // Fit is said of both texts, so of both read to their end; one that is too long already is.
    const half = (name: 'title' | 'description', text = 'Kitchen') => ({ page: { [name]: { text, length: text.length, truncated: true } } });
    expect(onPageAnswers(audit(half('title'))).search).toEqual({ text: 'Title read in part', status: null });
    expect(onPageAnswers(audit(half('description'))).search).toEqual({ text: 'Description read in part', status: null });
    expect(onPageAnswers(audit({ page: { ...half('title').page, ...half('description').page } })).search.text).toBe('Title and description read in part');
    expect(onPageAnswers(audit({ page: { ...half('title').page, description: null, descriptionTotal: 0 } })).search.text).toBe('No description, title read in part');
    expect(onPageAnswers(audit({ ...half('description'), description: MOBILE_CUT })).search).toEqual({ text: 'Description is cut off on mobile', status: 'warning' });
    // Nothing read of one is not one with nothing in it.
    expect(onPageAnswers(audit(half('title', ''))).search.text).toBe('Title not read');
    expect(onPageAnswers(audit({ page: { title: null, truncatedFields: ['titles'] } })).search.text).toBe('Title not read');

    expect(onPageAnswers(audit({ description: MOBILE_CUT })).search).toEqual({ text: 'Description is cut off on mobile', status: 'warning' });
    expect(onPageAnswers(audit({ description: MOBILE_CUT, findings: ['title-multiple'] })).search).toEqual({ text: 'More than one title and 1 more', status: 'warning' });

    // The description's width on desktop is a notice, but a cut is a cut: never "fit" beside one.
    const wide = audit({ description: DESKTOP_CUT, findings: ['meta-description-too-wide'] });
    expect(wide.content.snippet.descriptionDesktop?.truncated).toBe(true);
    expect(finding('meta-description-too-wide').severity).toBe('info');
    expect(onPageAnswers(wide).search).toEqual({ text: 'Description is cut off on desktop and mobile', status: 'warning' });
    // The title's is a warning of its own, and the description's adds to it once.
    const both = audit({ title: WIDE_TITLE, description: DESKTOP_CUT, findings: ['title-too-wide', 'meta-description-too-wide'] });
    expect(both.content.snippet.title?.truncated).toBe(true);
    expect(onPageAnswers(both).search).toEqual({ text: `${finding('title-too-wide').title} and 1 more`, status: 'warning' });
    // Another notice alone leaves both fitting.
    expect(onPageAnswers(audit({ findings: ['meta-description-too-short'] })).search).toEqual({ text: 'Title and description fit · 1 notice', status: null });

    const missing = (missingAlt: number, analysed = 2, total = 2) => onPageAnswers(audit({ findings: ['images-missing-alt'], page: { images: { analysed, total, missingAlt } } })).images;
    expect(missing(1)).toEqual({ text: '1 of 2 has no alt text', status: 'warning' });
    expect(missing(3, 500, 900)).toEqual({ text: '3 of 500 have no alt text in the first 500', status: 'warning' });
    expect(onPageAnswers(audit({ page: { images: { analysed: 0, total: 0, missingAlt: 0 } } })).images.text).toBe('No images');

    // Other canonicals and robots, as they are.
    expect(onPageAnswers(audit({ page: { canonical: 'https://kitchen.example/other', robots: 'max-snippet:20' } })).url.text).toBe('Canonical points to another address, robots set');
    expect(onPageAnswers(audit({ page: { canonical: null, canonicalTotal: 0 } })).url.text).toBe('No canonical, robots not set');

    // Lists and text cut at their limits.
    const long = words(audit({ page: { textTruncated: true, links: { analysed: 2_000, total: 100_000, internal: 1_999, external: 0, other: 1, nofollow: 0 } } }));
    expect(long).toMatchObject({ content: '440+ words', links: '1,999 internal, 0 external, 1 other in the first 2,000' });

    // Headings: hidden ones are in the total, and are neither listed nor a limit. Only a full list is "the first N".
    const headings = (count: number, headingTotal: number, partial = false) =>
      words(audit({ page: { partial, headingsTruncated: partial, headingTotal, headings: Array.from({ length: count }, () => ({ level: 1, text: 'Heading', imageOnly: false })) } }))['headings'];
    expect(headings(1, 2)).toBe('1 H1');
    expect(headings(0, 3)).toBe('No visible headings');
    expect(headings(0, 0)).toBe('No headings');
    expect(headings(SNAPSHOT_LIMITS.maxHeadings, 900)).toBe('300 H1 in the first 300');
    expect(headings(2, 900, true)).toBe('2 H1 in the part read');

    // Things the page has and frost read none of, before its time limit: never "0, none missing".
    const unread = words(
      audit({
        page: { partial: true, headingsTruncated: true, headings: [], headingTotal: 12, textTruncated: true, wordCount: 0, links: { analysed: 0, total: 40, internal: 0, external: 0, other: 0, nofollow: 0 }, images: { analysed: 0, total: 20, missingAlt: 0 } },
      }),
    );
    expect(unread).toMatchObject({ headings: '12 headings · not read', content: 'Words not counted', links: '40 links · not read', images: '20 images · alt text not checked' });
    expect(onPageAnswers(audit({ page: { partial: true, images: { analysed: 0, total: 1, missingAlt: 0 } } })).images).toEqual({ text: '1 image · alt text not checked', status: null });

    // A page read in part: what its totals count is known of all of it, as is a list or text that was finished before
    // the time ran out, and nothing else is said of the rest.
    const none = { title: null, titleTotal: 0, canonical: null, canonicalTotal: 0, headings: [], headingTotal: 0, images: { analysed: 0, total: 0, missingAlt: 0 } };
    const finished = { search: 'No title', url: 'No canonical, robots not set', headings: 'No headings', images: 'No images', links: '2 internal, 0 external', content: '440 words' };
    expect(words(audit({ page: { partial: true, ...none } }))).toEqual(finished);
    expect(words(audit({ page: { partial: true, ...none, textTruncated: true, links: { analysed: 2, total: 40, internal: 2, external: 0, other: 0, nofollow: 0 } } }))).toEqual({ ...finished, links: '2 internal, 0 external in the first 2', content: '440+ words in the part read' });
    // The page has them and frost did not read them: that is all it says.
    const late = { title: null, titleTotal: 1, description: null, descriptionTotal: 1, canonical: null, canonicalTotal: 1, robotsTotal: null, headings: [], headingTotal: 5, headingsTruncated: true };
    expect(words(audit({ page: { partial: true, ...late } }))).toMatchObject({ search: 'Title and description not read', url: 'Canonical not read, robots not read', headings: '5 headings · not read' });
    expect(words(audit({ page: { partial: true, ...late, title: null, titleTotal: 0 } }))['search']).toBe('No title, description not read');
  });
});

test('cut-words', () => {
  const measured = measureSnippet(TITLE, MOBILE_CUT);
  expect(cutWords(MOBILE_CUT, measured.descriptionDesktop)).toBeNull();
  const cut = cutWords(MOBILE_CUT, measured.descriptionMobile)!;
  expect(cut.kept + cut.lost).toBe(MOBILE_CUT);
  expect(cut.lost.trim().length).toBeGreaterThan(0);
  expect(measured.descriptionMobile.shown.startsWith(cut.kept)).toBe(true);
  // Whitespace is the measured text's, not the page's.
  const spaced = `  ${MOBILE_CUT.replaceAll(' ', '\n  ')}  `;
  expect(cutWords(spaced, measureSnippet(TITLE, spaced).descriptionMobile)).toEqual(cut);
  const japanese = '自宅で作る水出しコーヒーの淹れ方。豆の挽き方、比率、抽出時間、保存方法をやさしく解説します。'.repeat(4);
  const ja = cutWords(japanese, measureSnippet(TITLE, japanese).descriptionMobile)!;
  expect(ja.kept + ja.lost).toBe(japanese);
  expect(cutWords('', null)).toBeNull();
});
