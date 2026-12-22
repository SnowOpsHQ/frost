// Acceptance: specs/surface-parts.feature.md (The SEO Sheet's frame)
import { describe, expect, test } from 'vitest';
import { measureSnippet, type Finding, type SeoAudit } from '@app/seo-core';
import { SEO_RULE_SPECS } from '@app/specs/seo-rules.spec';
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

function audit(changes: { page?: object; description?: string; findings?: Finding['ruleId'][] } = {}): SeoAudit {
  const description = changes.description ?? SHORT;
  const heading = (level: number) => ({ level, text: `H${level}`, imageOnly: false });
  return {
    url: URL_,
    findings: (changes.findings ?? []).map(finding),
    content: { snippet: measureSnippet(TITLE, description) },
    page: {
      url: URL_,
      canonical: URL_,
      robots: null,
      title: { text: TITLE, length: TITLE.length },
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

    expect(onPageAnswers(audit({ description: MOBILE_CUT })).search).toEqual({ text: 'Description is cut off on mobile', status: 'warning' });
    expect(onPageAnswers(audit({ description: MOBILE_CUT, findings: ['title-multiple'] })).search).toEqual({ text: 'More than one title and 1 more', status: 'warning' });

    const missing = (missingAlt: number, analysed = 2, total = 2) => onPageAnswers(audit({ findings: ['images-missing-alt'], page: { images: { analysed, total, missingAlt } } })).images;
    expect(missing(1)).toEqual({ text: '1 of 2 has no alt text', status: 'warning' });
    expect(missing(3, 500, 900)).toEqual({ text: '3 of 500 have no alt text in the first 500', status: 'warning' });
    expect(onPageAnswers(audit({ page: { images: { analysed: 0, total: 0, missingAlt: 0 } } })).images.text).toBe('No images');

    // Other canonicals and robots, as they are.
    expect(onPageAnswers(audit({ page: { canonical: 'https://kitchen.example/other', robots: 'max-snippet:20' } })).url.text).toBe('Canonical points to another address, robots set');
    expect(onPageAnswers(audit({ page: { canonical: null } })).url.text).toBe('No canonical, robots not set');

    // Lists and text cut at their limits.
    const long = words(audit({ page: { headingTotal: 900, textTruncated: true, links: { analysed: 2_000, total: 100_000, internal: 1_999, external: 0, other: 1, nofollow: 0 } } }));
    expect(long).toMatchObject({ headings: '1 H1, 2 H2, 2 H3 in the first 5', content: '440+ words', links: '1,999 internal, 0 external, 1 other in the first 2,000' });

    // A page read in part: nothing is said of the rest.
    const partial = words(audit({ page: { partial: true, title: null, canonical: null, headings: [], headingTotal: 0, images: { analysed: 0, total: 0, missingAlt: 0 } } }));
    expect(partial).toMatchObject({ search: 'No title in the part read', url: 'No canonical, robots not set in the part read', headings: 'No headings in the part read', images: 'No images in the part read', links: '2 internal, 0 external in the part read', content: '440 words in the part read' });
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
