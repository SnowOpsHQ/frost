// @vitest-environment jsdom
// Spec: specs/page-type.spec.ts (PAGE_TYPE_LABELS, PAGE_TYPE_SIGNAL_LABELS, PAGE_TYPE_CONFIDENCE_LABELS, PAGE_TYPE_COPY),
// specs/intent-classifier.spec.ts (IntentState, IntentAnswer)
// Acceptance: specs/page-type.feature.md (Overview "Page" card), specs/seo-sidebar.feature.md (Overview, "Page" card;
// Overview's checks passed), specs/seo-rules.feature.md (passed-counts-rules-that-ran), specs/design-tokens.feature.md
// (pass-marks-draw-a-check: Overview's half)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TabState } from '@app/specs/browser.spec';
import type { IntentAnswer, IntentState } from '@app/specs/intent-classifier.spec';
import { PASS_CHECK } from '@app/specs/design-tokens.spec';
import { PAGE_TYPE_CONFIDENCE_LABELS, PAGE_TYPE_COPY, PAGE_TYPE_LABELS, PAGE_TYPE_SIGNAL_LABELS } from '@app/specs/page-type.spec';
import type { SeoAudit } from '@app/seo-core';
import type { A11yView } from '../compliance-view';
import { audit, PAGE } from './ai-readiness-fixtures';

const fake = vi.hoisted(() => ({
  target: '',
  intentState: 'ready' as IntentState,
  classify: [] as string[],
  answer: null as IntentAnswer | null,
  notes: [] as string[],
}));
vi.mock('../hooks/useSerp', () => ({
  serpActions: {
    classify: (query: string) => {
      fake.classify.push(query);
      return Promise.resolve(fake.answer);
    },
  },
  useIntentState: () => [fake.intentState, () => {}],
  useProbes: () => null,
}));
vi.mock('../ipc', () => ({
  actions: {},
  ipc: {
    content: {
      getNotes: {
        query: ({ url }: { url: string }) => {
          fake.notes.push(url);
          return Promise.resolve({ query: fake.target, variants: [], generation: 0 });
        },
      },
    },
  },
}));

const { Overview } = await import('../components/seo/Overview');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLDivElement;

const TAB = { id: 1, url: PAGE, title: 'Green tea', loading: false, error: null, crashed: false } as TabState;
const READY: IntentAnswer = { state: 'ready', result: { label: 'commercial', confidence: 0.82, scores: { informational: 0.1, navigational: 0.02, commercial: 0.82, transactional: 0.06 }, model: 'fake' } };

beforeEach(() => {
  Object.assign(fake, { target: '', intentState: 'ready', classify: [], answer: READY, notes: [] });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const one = (selector: string) => host.querySelector<HTMLElement>(selector);
const all = (selector: string) => [...host.querySelectorAll<HTMLElement>(selector)];
async function show(changes: Parameters<typeof audit>[0] = {}, passed = 0) {
  await act(async () => root.render(createElement(Overview, { audit: { ...audit(changes), passed }, tab: TAB, onOpenPanel: () => {} })));
  // The stored target answers, then the classifier.
  await act(async () => undefined);
}

describe('Overview "Page" card', () => {
  test('shows-type-and-signals', async () => {
    await show();
    const card = one('[data-testid="page-card"]')!;
    expect(card.querySelector('.seo-section-title')!.textContent).toBe(PAGE_TYPE_COPY.title);
    expect(one('[data-testid="page-type"]')!.textContent).toBe(PAGE_TYPE_LABELS.article);
    expect(one('[data-testid="page-type"]')!.dataset.type).toBe('article');
    const confidence = one('[data-testid="page-type-confidence"]')!;
    expect(confidence.dataset.confidence).toBe('high');
    expect(confidence.textContent).toBe(PAGE_TYPE_CONFIDENCE_LABELS.high);
    const signals = all('[data-testid="page-type-signal"]');
    expect(signals.map((s) => s.dataset.signal)).toEqual(['schema-type', 'og-type']);
    expect(signals[0]!.textContent).toContain(PAGE_TYPE_SIGNAL_LABELS['schema-type']);
    expect(signals[0]!.textContent).toContain('BlogPosting');
    expect(signals[1]!.textContent).toContain(PAGE_TYPE_SIGNAL_LABELS['og-type']);
    expect(one('[data-testid="page-type-note"]')).toBeNull();
    expect(card.textContent).toContain(PAGE_TYPE_COPY.note);

    // A conflict: frost says it is unsure, and which signal disagrees.
    await show({
      pageType: {
        type: 'product',
        confidence: 'unsure',
        signals: [
          { signal: 'schema-type', type: 'product', evidence: 'Product' },
          { signal: 'og-type', type: 'article', evidence: 'article' },
        ],
      },
    });
    expect(one('[data-testid="page-type"]')!.textContent).toBe(PAGE_TYPE_LABELS.product);
    expect(one('[data-testid="page-type-confidence"]')!.dataset.confidence).toBe('unsure');
    expect(one('[data-testid="page-type-note"]')!.textContent).toBe(PAGE_TYPE_COPY.conflict);
    expect(all('[data-testid="page-type-signal"]').map((s) => s.dataset.agrees)).toEqual(['true', 'false']);

    // No signal at all.
    await show({ pageType: { type: 'other', confidence: 'unsure', signals: [] } });
    expect(one('[data-testid="page-type"]')!.textContent).toBe(PAGE_TYPE_LABELS.other);
    expect(one('[data-testid="page-type-note"]')!.textContent).toBe(PAGE_TYPE_COPY.noSignals);
  });

  test('intent-only-with-target-and-enabled-intent', async () => {
    fake.target = '  green tea  ';
    fake.intentState = 'ready';
    await show();
    // The page's own notes, then the stored target query (as the query box sends it), once.
    expect(fake.notes).toContain(PAGE);
    expect(fake.classify).toEqual(['green tea']);
    const intent = one('[data-testid="page-intent"]')!;
    expect(intent.dataset.state).toBe('ready');
    expect(one('[data-testid="page-intent-label"]')!.textContent).toBe('Commercial');
    expect(intent.textContent).toContain('82%');
    expect(intent.textContent).toContain('green tea');
    expect(intent.textContent).toContain(PAGE_TYPE_COPY.intentLabel);
  });

  test('no-intent-otherwise', async () => {
    // No target query: nothing is classified, and the card says where to set one.
    fake.target = '';
    fake.intentState = 'ready';
    await show();
    expect(fake.classify).toEqual([]);
    expect(one('[data-testid="page-intent-label"]')).toBeNull();
    expect(one('[data-testid="page-intent"]')!.textContent).toContain(PAGE_TYPE_COPY.noTarget);
    act(() => root.unmount());

    // A target, but on-device intent is not ready: never classified (nothing downloads from here).
    for (const state of ['model-missing', 'downloading', 'unavailable'] as const) {
      root = createRoot(host);
      fake.target = 'green tea';
      fake.intentState = state;
      fake.classify = [];
      await show();
      expect(fake.classify, state).toEqual([]);
      expect(one('[data-testid="page-intent-label"]'), state).toBeNull();
      act(() => root.unmount());
    }
    root = createRoot(host);
    fake.intentState = 'model-missing';
    await show();
    expect(one('[data-testid="page-intent"]')!.textContent).toContain(PAGE_TYPE_COPY.intentOff);
  });
});

describe('Overview checks by category', () => {
  test('a-passing-category-draws-a-check', async () => {
    // One error in Title: its mark is the error square (no glyph); every other category passed and draws
    // the check (specs/design-tokens.spec.ts PASS_CHECK), as the SEO rail's pass dot does.
    const finding = { ruleId: 'title-missing', category: 'title', severity: 'error', title: 'No title', why: '', fix: '', details: { facts: [], samples: [] } };
    await act(async () => root.render(createElement(Overview, { audit: { ...audit(), counts: { error: 1, warning: 0, info: 0 }, findings: [finding] } as unknown as SeoAudit, tab: TAB, onOpenPanel: () => {} })));
    const rows = all('.seo-category');
    expect(rows.length).toBeGreaterThan(1);
    for (const row of rows) {
      const checks = [...row.querySelectorAll(`.status-mark ${PASS_CHECK.selector}`)];
      if (row.dataset.category === 'title') {
        expect(row.dataset.status).toBe('error');
        expect(checks).toHaveLength(0);
      } else if (row.dataset.category === 'accessibility') {
        expect(row.dataset.status).toBe('unchecked');
        expect(checks).toHaveLength(0);
        expect(row.textContent).toContain('Not run');
      } else {
        expect(row.dataset.status).toBe('pass');
        expect(checks).toHaveLength(1);
        expect(checks[0]!.getAttribute('viewBox')).toBe(PASS_CHECK.viewBox);
        expect(checks[0]!.getAttribute('aria-hidden')).toBe('true');
        expect(checks[0]!.querySelector('path')!.getAttribute('d')).toBe(PASS_CHECK.d);
      }
    }
  });
});

describe('Overview score card', () => {
  test('passed-counts-rules-that-ran', async () => {
    // The audit's own count (rules that ran and found nothing), not the catalog's size less the
    // findings: rules that never ran on the page are not passes.
    await show({}, 7);
    expect(one('.overview-score')!.textContent).toContain('Health score, 7 checks passed');
  });
});

describe('Overview summary', () => {
  // specs/margin.feature.md, Overview and Images
  test('margin-prioritises-findings', async () => {
    // seo-sheet-workflows.feature.md 01A. One compact summary leads; the fixes follow it.
    await show({}, 7);
    const summary = one('.overview-hero')!;
    expect(summary).not.toBeNull();
    const parts = ['.overview-score', '[data-testid="seo-check-strip"]', '[data-testid="seo-check-legend"]', '[data-testid="ai-readiness-tile"]'].map((selector) => summary.querySelector(selector));
    for (const part of parts) expect(part).not.toBeNull();
    for (let i = 1; i < parts.length; i++) expect(parts[i - 1]!.compareDocumentPosition(parts[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(summary.compareDocumentPosition(one('.seo-issues')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(summary.contains(one('.seo-issues'))).toBe(false);
    expect(one('.seo-priorities')!.textContent).toContain('0 to fix');
    expect(one('.seo-priorities')!.contains(one('[data-testid="seo-highlight-all"]'))).toBe(true);
    expect(one('[data-testid="seo-highlight-all"]')!.textContent).toBe('Highlight everything');
    for (const severity of ['error', 'warning']) expect(one('.seo-priorities')!.querySelector(`[data-testid="seo-count-${severity}"]`)).not.toBeNull();
    const open = summary.querySelector('[data-testid="ai-readiness-open"]')!;
    expect(summary.querySelector('[data-testid="ai-readiness-basis"]')!.compareDocumentPosition(open) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  const withFindings = (...severities: ('error' | 'warning' | 'info')[]) => {
    const findings = severities.map((severity, i) => ({ ruleId: ['title-missing', 'h1-multiple', 'url-too-long'][i], category: ['title', 'headings', 'url'][i], severity, title: `Finding ${i}`, why: 'Why', fix: `Fix ${i}`, details: { facts: [], samples: [] } }));
    const count = (severity: string) => severities.filter((s) => s === severity).length;
    return { ...audit(), counts: { error: count('error'), warning: count('warning'), info: count('info') }, findings } as unknown as SeoAudit;
  };
  const render = (value: SeoAudit) => act(async () => root.render(createElement(Overview, { audit: value, tab: TAB, onOpenPanel: () => {} })));

  test('first-finding-starts-open', async () => {
    await render(withFindings('error', 'warning', 'info'));
    const issues = () => all('[data-testid="seo-issue"]').map((issue) => issue.dataset.open);
    expect(issues()).toEqual(['true', 'false']);
    expect(one('[data-testid="seo-issue-fix"]')!.textContent).toBe('Fix 0');
    const actions = one('.finding-actions')!;
    expect(actions.querySelector('button')!.textContent).toBe('Open in Content');
    expect(actions.querySelector('summary')!.textContent).toBe('Why and evidence');
    await act(async () => one('[data-testid="seo-issue-toggle"]')!.click());
    expect(issues()).toEqual(['false', 'false']);
    act(() => root.unmount());
    root = createRoot(host);
    await render({ ...withFindings('info') });
    expect(all('[data-testid="seo-issue"]')).toHaveLength(0);
    await act(async () => one('[data-testid="seo-show-all"]')!.click());
    expect(issues()).toEqual(['false']);
  });

  test('strip-jumps-to-the-check', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    await render(withFindings('error'));
    const mark = one('[data-testid="seo-check-strip"] [data-id="title"]')!;
    expect(mark.getAttribute('aria-label')).toBe('Title: 1 error');
    await act(async () => mark.click());
    expect(document.activeElement).toBe(one('.seo-category[data-category="title"]'));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
  });
});

describe('Overview says what was not checked', () => {
  const DONE = { kind: 'results', report: { partial: false } } as unknown as A11yView;
  const clear = async (value: SeoAudit, accessibility?: A11yView) => {
    await act(async () => root.render(createElement(Overview, { audit: value, tab: TAB, accessibility, onOpenPanel: () => {} })));
    return one('[data-testid="seo-all-clear"]')!.textContent;
  };
  test('all-clear-only-when-every-area-ran', async () => {
    expect(await clear(audit(), DONE)).toBe('Every on-page check passed.');
    // The accessibility test waits for the user: nothing wrong so far, which is not every check.
    expect(await clear(audit())).toBe('No errors or warnings.');
    expect(await clear(audit({ javascript: { status: 'ready', verdict: null, verdictWhole: false, partial: true } }), DONE)).toBe('No errors or warnings.');
  });

  // specs/seo-sheet-workflows.feature.md — overview-checks-round-trip
  test('overview-checks-round-trip after Accessibility completes', async () => {
    Element.prototype.scrollIntoView = vi.fn();
    const mark = () => one('.result-pick[data-id="accessibility"]')!;
    await clear(audit());
    expect(all('.result-pick')).toHaveLength(19);
    expect(mark().querySelector('.result-mark')!.getAttribute('data-status')).toBe('unchecked');
    await act(async () => mark().click());
    expect(document.activeElement).toBe(one('.seo-category[data-category="accessibility"]'));
    await clear(audit(), DONE);
    expect(all('.result-pick')).toHaveLength(19);
    expect(mark().querySelector('.result-mark')!.getAttribute('data-status')).toBe('pass');
    await act(async () => one('[data-testid="seo-categories"] + button')!.click());
    expect(document.activeElement).toBe(mark());
  });

  test('preview-does-not-call-an-unread-tag-missing', async () => {
    const text = () => one('[data-testid="seo-preview"]')!.textContent;
    const value = audit();
    await clear({ ...value, page: { ...value.page, title: null, titleTotal: 0, description: null, descriptionTotal: 0 } }, DONE);
    expect(text()).toContain('(no title)');
    expect(text()).toContain('No meta description');
    await clear({ ...value, page: { ...value.page, partial: true, title: null, description: null } }, DONE);
    expect(text()).toContain('(title not read)');
    expect(text()).toContain('Meta description not read.');
  });
});
