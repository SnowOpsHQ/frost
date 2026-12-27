// @vitest-environment jsdom
// Spec: specs/ai-answers.spec.ts (AI_ANSWERS_VIEW_TEXT, AI_ANSWER_RETENTION_LABELS, AI_ANSWERS_RUN_REFUSAL_TEXT),
// specs/ai-answers.schema.ts (AiAnswersView, AiAnswerRecord, AiAnswerSummary, AiAnswersRunAnswer: types only),
// specs/ai-search.spec.ts (AI_SEARCH_ENGINE_LABELS), specs/data-sources.spec.ts (LEGAL_GATE_NOTE, DATA_SPEND_NOTE)
// Acceptance: specs/ai-answers.feature.md (Renderer) · plan docs/plans/phase-12-big-bets.md Decision 9, Global
// constraints ("Untrusted text": inert, links not clickable until Open in tab), Task 9 (renderer `ai-answers-view.test.ts`),
// "As built" (the renderer reads `available` from main)
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AI_ANSWER_MARKS_SHOWN, AI_ANSWER_RETENTION_LABELS, AI_ANSWERS_LIMITS, AI_ANSWERS_VIEW_TEXT, aiAnswerRetentionDeletes, citedHostOf } from '@app/specs/ai-answers.spec';
import type { AiAnswerRecord, AiAnswerSummary, AiAnswersRunAnswer, AiAnswersView } from '@app/specs/ai-answers.schema';
import { AI_SEARCH_ENGINE_LABELS } from '@app/specs/ai-search.spec';
import { DATA_SPEND_NOTE, LEGAL_GATE_NOTE } from '@app/specs/data-sources.spec';
import { aiAnswersPaletteSources } from '../ai-answers-palette';
import { answerParagraphs, askControl, citationRows, citedHeadline, domainGroups, engineCaveat, engineChoices, engineLabel, engineShortLabel, marksShown, positionText, sourceMarks, sourcesText, watchedDomainOf } from '../ai-answers-view';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CITATIONS = [
  { url: 'https://tea.example/brewing', title: 'Brewing' },
  { url: 'https://shop.tea.example/kettles', title: 'Kettles' },
  { url: 'https://leaf.example.org/guide', title: '' },
  { url: 'https://www.tea.example/faq', title: 'FAQ' },
];

const RECORD: AiAnswerRecord = {
  id: 7,
  query: 'how hot for green tea',
  engine: 'chatgpt',
  via: 'api',
  provider: 'openai-search',
  origin: 'agent',
  answer: 'Use <img src=x onerror="alert(1)"> **80 °C** water, see [this](https://evil.example).\nSteep two minutes.',
  answerTruncated: false,
  citations: CITATIONS,
  citationsTotal: 4,
  citedDomains: ['tea.example', 'example.org'],
  chatId: null,
  createdAt: Date.UTC(2026, 10, 10, 9, 30),
};
const SUMMARY: AiAnswerSummary = { id: 7, query: RECORD.query, engine: 'chatgpt', via: 'api', provider: 'openai-search', origin: 'agent', preview: 'Use …', citationCount: 4, citedDomains: RECORD.citedDomains, citedHosts: ['tea.example', 'shop.tea.example', 'leaf.example.org', 'www.tea.example'], chatId: null, createdAt: RECORD.createdAt };

function view(open = false, patch: Partial<AiAnswersView> = {}): AiAnswersView {
  return {
    retention: '30d',
    defaultEngine: null,
    engines: [
      { engine: 'perplexity', provider: 'perplexity', available: open, hasKey: open, via: null, usable: open },
      { engine: 'chatgpt', provider: 'openai-search', available: open, hasKey: false, via: null, usable: false },
      { engine: 'google-ai-mode', provider: null, available: false, hasKey: false, via: null, usable: false },
    ],
    ...patch,
  };
}

describe('the AI answers view, pure', () => {
  test('ai-answers-text-inert', () => {
    // Paragraphs of plain text: nothing parsed, the markup and markdown kept as characters.
    expect(answerParagraphs(RECORD.answer)).toEqual(['Use <img src=x onerror="alert(1)"> **80 °C** water, see [this](https://evil.example).', 'Steep two minutes.']);
    expect(answerParagraphs('a\n\n\nb\r\nc  ')).toEqual(['a', 'b', 'c']);
    // ChatGPT is labelled as what it is.
    expect(engineLabel('chatgpt')).toBe('OpenAI web search — may differ from the ChatGPT app');
    // A select's option names the engine only (the full label was cut); the caveat is a sentence beside it.
    expect(engineShortLabel('chatgpt')).toBe('OpenAI web search');
    expect(engineCaveat('chatgpt')).toBe('OpenAI web search may differ from the ChatGPT app.');
    expect(engineShortLabel('perplexity')).toBe(AI_SEARCH_ENGINE_LABELS.perplexity);
    expect(engineCaveat('perplexity')).toBeNull();
    expect(engineCaveat('google-ai-mode')).toBeNull();
    expect(engineCaveat(null)).toBeNull();
  });

  test('ai-answers-links-open-in-tab-only', () => {
    const rows = citationRows([...CITATIONS, { url: 'javascript:alert(1)', title: 'x' }, { url: 'file:///etc/passwd', title: 'y' }], null);
    // http(s) only can be opened; the rest is text.
    expect(rows.map((row) => row.openable)).toEqual([true, true, true, true, false, false]);
    expect(rows[1]).toMatchObject({ url: 'https://shop.tea.example/kettles', host: 'shop.tea.example', domain: 'tea.example', title: 'Kettles' });
    // A citation without a title shows its URL as text.
    expect(rows[2]!.title).toBe('');
    // Defence in depth (Task 8 drops them): a URL with a username or password is never openable and is shown without them.
    const credentialed = citationRows(
      [
        { url: 'https://user:secret@tea.example/private', title: 'p' },
        { url: 'https://token@tea.example/x', title: 't' },
        { url: 'http://:pw@leaf.example.org/', title: 'w' },
      ],
      'tea.example',
    );
    expect(credentialed.map((row) => [row.url, row.openable])).toEqual([
      ['https://tea.example/private', false],
      ['https://tea.example/x', false],
      ['http://leaf.example.org/', false],
    ]);
    expect(credentialed.map((row) => row.url).join(' ')).not.toMatch(/secret|token|pw|@/);
    expect(credentialed[0]!.watched).toBe(true);
    // Counted in words.
    expect([sourcesText(0), sourcesText(1), sourcesText(2)]).toEqual(['0 sources', '1 source', '2 sources']);
  });

  test('ai-answers-cited-domains-grouped', () => {
    expect(domainGroups(CITATIONS, null)).toEqual([
      { domain: 'tea.example', count: 3, watched: false },
      { domain: 'example.org', count: 1, watched: false },
    ]);
  });

  test('ai-answers-watched-domain-highlighted', () => {
    // Typed as a host or a URL: its registrable domain.
    expect(watchedDomainOf('https://blog.tea.example/post')).toBe('tea.example');
    expect(watchedDomainOf('www.TEA.example')).toBe('tea.example');
    expect(watchedDomainOf('  ')).toBeNull();
    expect(watchedDomainOf('not a domain!')).toBeNull();
    const watched = watchedDomainOf('tea.example');
    expect(citationRows(CITATIONS, watched).map((row) => row.watched)).toEqual([true, true, false, true]);
    expect(domainGroups(CITATIONS, watched)[0]).toEqual({ domain: 'tea.example', count: 3, watched: true });
  });

  test('ai-answers-headline', () => {
    const cites = { citedHosts: ['blog.tea.example'] };
    const not = { citedHosts: ['example.org', ''] };
    expect(citedHeadline([cites, cites], { more: false, total: 2 }, 'tea.example')).toBe('Cited in 2 of 2 answers');
    expect(citedHeadline([cites, not, not], { more: false, total: 3 }, 'tea.example')).toBe('Cited in 1 of 3 answers');
    expect(citedHeadline([not], { more: false, total: 1 }, 'tea.example')).toBe('Cited in 0 of 1 answer');
    // Older ones not loaded: said of the newest only.
    expect(citedHeadline([cites, not], { more: true, total: 57 }, 'tea.example')).toBe('Cited in 1 of the newest 2 answers');
    expect(citedHeadline([cites, not], { more: true, total: 57 }, null)).toBe('57 answers kept');
    expect(citedHeadline([cites], { more: false, total: 1 }, null)).toBe('1 answer kept');
    expect(citedHeadline([], { more: false, total: 0 }, 'tea.example')).toBe(AI_ANSWERS_VIEW_TEXT.noAnswers);
  });

  test('ai-answers-one-host-rule', () => {
    // A host longer than a host name can be is none, in the row's count and in the open answer alike.
    for (const [length, cites] of [[AI_ANSWERS_LIMITS.maxDomainChars, true], [AI_ANSWERS_LIMITS.maxDomainChars + 1, false]] as const) {
      const host = `${'a'.repeat(length - '.tea.example'.length)}.tea.example`;
      const citations = [{ url: `https://${host}/x`, title: '' }];
      expect(citedHostOf(citations[0]!.url)).toBe(cites ? host : '');
      expect(citationRows(citations, 'tea.example')[0]!.watched).toBe(cites);
      expect(domainGroups(citations, 'tea.example')).toHaveLength(cites ? 1 : 0);
      expect(citedHeadline([{ citedHosts: citations.map(({ url }) => citedHostOf(url)) }], { more: false, total: 1 }, 'tea.example')).toBe(`Cited in ${cites ? 1 : 0} of 1 answer`);
    }
  });

  test('ai-answers-source-marks', () => {
    const marks = sourceMarks(SUMMARY.citedHosts, 'tea.example');
    expect(marks.map((mark) => mark.watched)).toEqual([true, true, false, true]);
    expect(marks.map((mark) => mark.n)).toEqual([1, 2, 3, 4]);
    expect(positionText(marks, 'tea.example')).toBe('Sources 1, 2, 4 of 4');
    expect(positionText(sourceMarks(['a.example', 'tea.example'], 'tea.example'), 'tea.example')).toBe('Source 2 of 2');
    expect(positionText(sourceMarks(['a.example', ''], 'tea.example'), 'tea.example')).toBe('Not in 2 sources');
    expect(positionText(sourceMarks(['a.example'], null), null)).toBeNull();
    expect(positionText([], 'tea.example')).toBe('No sources');
    expect(marksShown(marks)).toEqual({ marks, left: 0 });
    // A long list is cut, the watched one kept in its place.
    const long = sourceMarks([...Array.from({ length: 11 }, (_, i) => `s${i}.example`), 'tea.example', 'z.example'], 'tea.example');
    const cut = marksShown(long);
    expect(cut.marks.map((mark) => mark.n)).toEqual([1, 2, 3, 12]);
    expect(cut.marks).toHaveLength(AI_ANSWER_MARKS_SHOWN);
    expect(cut.left).toBe(9);
    const mine = sourceMarks(Array.from({ length: 7 }, () => 'tea.example'), 'tea.example');
    expect(positionText(mine, 'tea.example')).toBe('Sources 1, 2, 3, 4 and 3 more of 7');
  });

  test('ai-answers-gated-providers-disabled', () => {
    // As shipped: every engine disabled with the gate's note; google-ai-mode has no API.
    const gated = engineChoices(view());
    expect(gated.map((choice) => [choice.engine, choice.disabled, choice.note])).toEqual([
      ['perplexity', true, LEGAL_GATE_NOTE],
      ['chatgpt', true, LEGAL_GATE_NOTE],
      ['google-ai-mode', true, 'frost has no API for that AI engine in this build.'],
    ]);
    expect(gated.map((choice) => choice.label)).toEqual(['Perplexity', 'OpenAI web search', 'Google AI Mode']);
    expect(askControl(view(), '', 'green tea')).toEqual({ disabled: true, note: LEGAL_GATE_NOTE });
    // A gate open: the usable engine is offered; one without its key is not.
    const open = engineChoices(view(true));
    expect(open.map((choice) => [choice.engine, choice.disabled])).toEqual([
      ['perplexity', false],
      ['chatgpt', true],
      ['google-ai-mode', true],
    ]);
    expect(open[1]!.note).toBe('Add its key in Settings › Data sources.');
    expect(askControl(view(true), '', 'green tea')).toEqual({ disabled: false, note: null });
    expect(askControl(view(true), 'chatgpt', 'green tea')).toEqual({ disabled: true, note: 'Add its key in Settings › Data sources.' });
    expect(askControl(view(true), '', '   ')).toEqual({ disabled: true, note: null });
    expect(askControl(null, '', 'tea')).toEqual({ disabled: true, note: null });
  });

  test('ai-answers-retention-change-deletes', () => {
    // Shorter, or off, deletes now (the view asks first); longer never does.
    expect(aiAnswerRetentionDeletes('30d', '7d')).toBe(true);
    expect(aiAnswerRetentionDeletes('forever', '30d')).toBe(true);
    expect(aiAnswerRetentionDeletes('7d', 'off')).toBe(true);
    expect(aiAnswerRetentionDeletes('7d', '30d')).toBe(false);
    expect(aiAnswerRetentionDeletes('off', '7d')).toBe(false);
    expect(aiAnswerRetentionDeletes('30d', 'forever')).toBe(false);
    expect(aiAnswerRetentionDeletes('30d', '30d')).toBe(false);
  });

  test('ai-answers-palette', () => {
    const api = { open: vi.fn() };
    const sources = aiAnswersPaletteSources(api);
    const actions = sources.map((source) => (typeof source === 'function' ? null : source));
    expect(actions.map((action) => [action?.id, action?.label])).toEqual([
      ['ai-answers.ask', 'Ask AI engines…'],
      ['ai-answers.show', 'Show AI answers'],
    ]);
    actions[0]!.run({} as never);
    expect(api.open).toHaveBeenLastCalledWith({ focus: 'ask' });
    actions[1]!.run({} as never);
    expect(api.open).toHaveBeenLastCalledWith({ focus: 'list' });
  });
});

// ---- The sheet ------------------------------------------------------------------------------------

const ipcMock = vi.hoisted(() => ({
  view: { current: null as unknown },
  list: vi.fn(),
  get: vi.fn(),
  run: vi.fn(),
  del: vi.fn(),
  deleteAll: vi.fn(),
  setRetention: vi.fn(),
  setVia: vi.fn(),
  setDefaultEngine: vi.fn(),
  navigate: vi.fn(async (_url: string) => true),
}));
const never = () => new Promise<never>(() => undefined);
vi.mock('../ipc', () => ({
  ipc: {
    aiAnswers: {
      view: { query: async () => ipcMock.view.current },
      list: { query: (input: unknown) => ipcMock.list(input) },
      get: { query: (input: unknown) => ipcMock.get(input) },
      run: { mutate: (input: unknown) => ipcMock.run(input) },
      delete: { mutate: (input: unknown) => ipcMock.del(input) },
      deleteAll: { mutate: () => ipcMock.deleteAll() },
      setRetention: { mutate: (input: unknown) => ipcMock.setRetention(input) },
      setVia: { mutate: (input: unknown) => ipcMock.setVia(input) },
      setDefaultEngine: { mutate: (input: unknown) => ipcMock.setDefaultEngine(input) },
    },
    help: { watch: { query: never } },
    gsc: { watch: { query: never } },
    account: { watch: { query: never }, settingsWatch: { query: never } },
  },
  actions: { focusPage: async () => false, navigate: (url: string) => ipcMock.navigate(url), listProjects: async () => [] },
}));

describe('the AI answers sheet', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    ipcMock.list.mockReset().mockResolvedValue({ rows: [SUMMARY], more: false, total: 1 });
    ipcMock.get.mockReset().mockResolvedValue(RECORD);
    ipcMock.run.mockReset();
    ipcMock.del.mockReset().mockResolvedValue(true);
    ipcMock.deleteAll.mockReset().mockResolvedValue(true);
    ipcMock.setRetention.mockReset().mockResolvedValue(true);
    ipcMock.setVia.mockReset().mockResolvedValue('ok');
    ipcMock.setDefaultEngine.mockReset().mockResolvedValue('ok');
    ipcMock.navigate.mockClear();
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  async function show(current: AiAnswersView, focus: 'ask' | 'list' = 'list') {
    ipcMock.view.current = current;
    const { AiAnswersSheet } = await import('../components/ai-answers/AiAnswers');
    const { openAiAnswers } = await import('../components/ai-answers/ai-answers-sheet');
    act(() => root.render(createElement(AiAnswersSheet, { tab: { id: 1, documentSeq: 1, loading: false, url: 'https://blog.tea.example/x' } as never, historySeq: undefined, onOpen: () => undefined })));
    await act(async () => openAiAnswers({ focus }));
    for (let i = 0; i < 4; i++) await act(async () => undefined);
  }
  const q = <T extends Element = HTMLElement>(testId: string) => host.querySelector<T & HTMLElement>(`[data-testid="${testId}"]`);
  const all = (testId: string) => [...host.querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`)];
  const type = (input: HTMLInputElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  test('ai-answers-text-inert', async () => {
    await show(view());
    expect(q('ai-answers-view')).not.toBeNull();
    // The newest answer is shown; its text is text.
    expect(ipcMock.get).toHaveBeenCalledWith({ id: 7 });
    const answer = q('ai-answer-text')!;
    expect(answer.textContent).toContain('<img src=x onerror="alert(1)"> **80 °C** water');
    expect(answer.querySelector('img, b, strong, a')).toBeNull();
    // Each paragraph takes its own direction.
    expect([...answer.querySelectorAll('p')].map((p) => p.getAttribute('dir'))).toEqual(['auto', 'auto']);
    // The row counts its sources in words.
    expect(q('ai-answers-row')!.textContent).toContain('4 sources');
    // No link anywhere in the sheet: URLs are text.
    expect(host.querySelector('a')).toBeNull();
    expect(q('ai-answer-meta')!.textContent).toContain(AI_SEARCH_ENGINE_LABELS.chatgpt);
    expect(q('ai-answer-meta')!.textContent).toContain('API');
    // The chat-retention note and the inert-text note.
    expect(q('ai-answers-chat-retention-note')!.textContent).toBe(AI_ANSWERS_VIEW_TEXT.chatRetentionNote);
  });

  test('ai-answers-links-open-in-tab-only', async () => {
    await show(view());
    const opens = all('ai-answer-open-in-tab');
    expect(opens).toHaveLength(4);
    await act(async () => opens[1]!.click());
    expect(ipcMock.navigate).toHaveBeenCalledWith('https://shop.tea.example/kettles');
    // The sheet closes so the page shows.
    expect(q('ai-answers-view')).toBeNull();
  });

  test('ai-answers-watched-domain-highlighted', async () => {
    await show(view());
    // By default the active tab's registrable domain.
    expect(q<HTMLInputElement>('ai-answers-watch')!.value).toBe('tea.example');
    expect(all('ai-answer-citation').map((row) => row.dataset['watched'] === 'true')).toEqual([true, true, false, true]);
    // Not by colour alone: screen readers hear it.
    expect(all('ai-answer-citation').map((row) => row.querySelector('.ai-answer-tag')?.textContent ?? null)).toEqual(['Watched', 'Watched', null, 'Watched']);
    expect(q('ai-answers-position')!.textContent).toBe('Sources 1, 2, 4 of 4');
    expect(q('ai-answers-headline')!.textContent).toBe('Cited in 1 of 1 answer');
    expect(q('ai-answers-pick')!.querySelector('.visually-hidden')!.textContent).toContain('watched');
    const groups = all('ai-answer-domain');
    expect(groups.map((group) => group.textContent)).toEqual(['tea.example · 3 · watched', 'example.org · 1']);
    await act(async () => type(q<HTMLInputElement>('ai-answers-watch')!, 'example.org'));
    expect(all('ai-answer-domain').map((group) => group.dataset['watched'] === 'true')).toEqual([false, true]);
    expect(q('ai-answers-position')!.textContent).toBe('Source 3 of 4');
    await act(async () => type(q<HTMLInputElement>('ai-answers-watch')!, 'other.example'));
    expect(q('ai-answers-position')!.textContent).toBe('Not in 4 sources');
    expect(q('ai-answers-headline')!.textContent).toBe('Cited in 0 of 1 answer');
  });

  test('ai-answers-gated-providers-disabled', async () => {
    await show(view(), 'ask');
    // Focus goes to the question.
    expect(document.activeElement).toBe(q('ai-answers-query'));
    await act(async () => type(q<HTMLInputElement>('ai-answers-query')!, 'green tea'));
    expect(q<HTMLButtonElement>('ai-answers-ask')!.disabled).toBe(true);
    expect(q('ai-answers-ask-note')!.textContent).toBe(LEGAL_GATE_NOTE);
    const options = [...q<HTMLSelectElement>('ai-answers-engine')!.options];
    expect(options.map((option) => [option.value, option.disabled])).toEqual([
      ['', false],
      ['perplexity', true],
      ['chatgpt', true],
      ['google-ai-mode', true],
    ]);
    // The options name the engine only, so none is cut; no engine to ask yet, so no caveat.
    expect(options.map((option) => option.textContent)).toEqual([AI_ANSWERS_VIEW_TEXT.defaultEngineChoice, 'Perplexity', 'OpenAI web search', 'Google AI Mode']);
    expect(q('ai-answers-engine-caveat')).toBeNull();
    await act(async () => q('ai-answers-tab-settings')!.click());
    // The settings name engines the same way (each "Reach through" row, the default engine's options).
    expect(all('ai-answers-engine-note-chatgpt')[0]!.closest('li')!.querySelector('span')!.textContent).toBe(`OpenAI web search · ${AI_ANSWERS_VIEW_TEXT.viaLabel}`);
    expect([...q<HTMLSelectElement>('ai-answers-default-engine')!.options].map((option) => option.textContent)).toEqual([AI_ANSWERS_VIEW_TEXT.noDefaultEngine, 'Perplexity', 'OpenAI web search', 'Google AI Mode']);
    // The settings: the api via of a gated engine is disabled with the note; off stays possible.
    const via = q<HTMLSelectElement>('ai-answers-via-perplexity')!;
    expect([...via.options].map((option) => [option.value, option.disabled])).toEqual([
      ['api', true],
      ['off', false],
    ]);
    expect(q('ai-answers-engine-note-perplexity')!.textContent).toBe(LEGAL_GATE_NOTE);
    expect(ipcMock.run).not.toHaveBeenCalled();
  });

  test('ai-answers-engine-caveat-beside-the-select', async () => {
    // OpenAI web search set up: chosen, its caveat shows beside the select (and describes it); the
    // confirm and the answer's meta line keep the full label.
    const chatgptOpen = view(true, {
      engines: [
        { engine: 'perplexity', provider: 'perplexity', available: true, hasKey: true, via: null, usable: true },
        { engine: 'chatgpt', provider: 'openai-search', available: true, hasKey: true, via: null, usable: true },
        { engine: 'google-ai-mode', provider: null, available: false, hasKey: false, via: null, usable: false },
      ],
    });
    await show(chatgptOpen, 'ask');
    // The default is Perplexity (the first usable): no caveat.
    expect(q('ai-answers-engine-caveat')).toBeNull();
    const select = q<HTMLSelectElement>('ai-answers-engine')!;
    await act(async () => {
      select.value = 'chatgpt';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const caveat = q('ai-answers-engine-caveat')!;
    expect(caveat.textContent).toBe('OpenAI web search may differ from the ChatGPT app.');
    expect(select.getAttribute('aria-describedby')).toBe(caveat.id);
    await act(async () => type(q<HTMLInputElement>('ai-answers-query')!, 'green tea'));
    await act(async () => q('ai-answers-ask')!.click());
    expect(q('ai-answers-confirm')!.textContent).toContain(AI_SEARCH_ENGINE_LABELS.chatgpt);
    expect(q('ai-answer-meta')!.textContent).toContain(AI_SEARCH_ENGINE_LABELS.chatgpt);
    // The list row names the engine only.
    expect(q('ai-answers-row')!.textContent).toContain('OpenAI web search');
    expect(q('ai-answers-row')!.textContent).not.toContain('ChatGPT app');
  });

  test('ai-answers-view-shows-cost-note-first', async () => {
    const answer: AiAnswersRunAnswer = { status: 'ok', answer: { ...RECORD, id: 8, origin: 'view', query: 'green tea' } };
    ipcMock.run.mockResolvedValue(answer);
    await show(view(true), 'ask');
    // The cost note is on the form before anything.
    expect(q('ai-answers-cost-note')!.textContent).toContain(DATA_SPEND_NOTE);
    await act(async () => type(q<HTMLInputElement>('ai-answers-query')!, 'green tea'));
    expect(q<HTMLButtonElement>('ai-answers-ask')!.disabled).toBe(false);
    // Ask asks first: the note and Send, nothing sent yet.
    await act(async () => q('ai-answers-ask')!.click());
    expect(ipcMock.run).not.toHaveBeenCalled();
    expect(q('ai-answers-confirm')!.textContent).toContain(DATA_SPEND_NOTE);
    expect(q('ai-answers-confirm')!.textContent).toContain(AI_SEARCH_ENGINE_LABELS.perplexity);
    // Cancel sends nothing; Send sends once.
    await act(async () => q('ai-answers-cancel')!.click());
    expect(q('ai-answers-confirm')).toBeNull();
    await act(async () => q('ai-answers-ask')!.click());
    await act(async () => q('ai-answers-send')!.click());
    for (let i = 0; i < 3; i++) await act(async () => undefined);
    expect(ipcMock.run).toHaveBeenCalledTimes(1);
    expect(ipcMock.run).toHaveBeenCalledWith({ query: 'green tea', engine: 'perplexity' });
    // The answer shows.
    expect(q('ai-answer-query')!.textContent).toContain('green tea');
    // A refusal is said in main's words.
    ipcMock.run.mockResolvedValue({ status: 'refused', reason: 'unavailable', note: LEGAL_GATE_NOTE });
    await act(async () => q('ai-answers-ask')!.click());
    await act(async () => q('ai-answers-send')!.click());
    for (let i = 0; i < 3; i++) await act(async () => undefined);
    expect(q('ai-answers-status')!.textContent).toBe(LEGAL_GATE_NOTE);
  });

  test('ai-answers-busy-ask-opens-nothing', async () => {
    let finish: (answer: AiAnswersRunAnswer) => void = () => undefined;
    ipcMock.run.mockImplementation(() => new Promise<AiAnswersRunAnswer>((resolve) => (finish = resolve)));
    await show(view(true), 'ask');
    await act(async () => type(q<HTMLInputElement>('ai-answers-query')!, 'green tea'));
    await act(async () => q('ai-answers-ask')!.click());
    await act(async () => q('ai-answers-send')!.click());
    // While it runs: Ask is busy (aria-disabled, still focusable) and a click on it asks nothing.
    expect(q('ai-answers-ask')!.getAttribute('aria-disabled')).toBe('true');
    expect(q<HTMLButtonElement>('ai-answers-ask')!.disabled).toBe(false);
    await act(async () => q('ai-answers-ask')!.click());
    expect(q('ai-answers-confirm')).toBeNull();
    expect(ipcMock.run).toHaveBeenCalledTimes(1);
    // Once the answer is in, Ask asks again.
    await act(async () => finish({ status: 'ok', answer: { ...RECORD, id: 9, origin: 'view', query: 'green tea' } }));
    for (let i = 0; i < 3; i++) await act(async () => undefined);
    expect(q('ai-answers-ask')!.getAttribute('aria-disabled')).toBeNull();
    await act(async () => q('ai-answers-ask')!.click());
    expect(q('ai-answers-confirm')).not.toBeNull();
  });

  test('ai-answers-delete-asks-first', async () => {
    await show(view());
    // Delete asks first.
    await act(async () => q('ai-answer-delete')!.click());
    expect(ipcMock.del).not.toHaveBeenCalled();
    await act(async () => q('ai-answer-delete-keep')!.click());
    expect(ipcMock.del).not.toHaveBeenCalled();
    await act(async () => q('ai-answer-delete')!.click());
    await act(async () => q('ai-answer-delete-confirm')!.click());
    expect(ipcMock.del).toHaveBeenCalledWith({ id: 7 });
    // Delete all asks first.
    await act(async () => q('ai-answers-delete-all')!.click());
    expect(ipcMock.deleteAll).not.toHaveBeenCalled();
    expect(q('ai-answers-delete-all-confirm-row')!.textContent).toContain(AI_ANSWERS_VIEW_TEXT.deleteAllConfirm);
    await act(async () => q('ai-answers-delete-all-confirm')!.click());
    expect(ipcMock.deleteAll).toHaveBeenCalledTimes(1);
    // The retention select: a longer one is saved at once.
    await act(async () => q('ai-answers-tab-settings')!.click());
    const retention = q<HTMLSelectElement>('ai-answers-retention')!;
    expect([...retention.options].map((option) => option.textContent)).toEqual(Object.values(AI_ANSWER_RETENTION_LABELS));
    const choose = (value: string) =>
      act(async () => {
        retention.value = value;
        retention.dispatchEvent(new Event('change', { bubbles: true }));
      });
    await choose('forever');
    expect(ipcMock.setRetention).toHaveBeenCalledWith({ retention: 'forever' });
    expect(q('ai-answers-retention-confirm-row')).toBeNull();
    // A shorter one (the view still says 30d) asks first, like Delete all; Keep saves nothing.
    ipcMock.setRetention.mockClear();
    await choose('7d');
    expect(ipcMock.setRetention).not.toHaveBeenCalled();
    expect(q('ai-answers-retention-confirm-row')!.textContent).toContain(AI_ANSWERS_VIEW_TEXT.retentionShorterConfirm);
    await act(async () => q('ai-answers-retention-keep')!.click());
    expect(q('ai-answers-retention-confirm-row')).toBeNull();
    expect(ipcMock.setRetention).not.toHaveBeenCalled();
    // Off asks with its own words; Change saves it.
    await choose('off');
    expect(q('ai-answers-retention-confirm-row')!.textContent).toContain(AI_ANSWERS_VIEW_TEXT.retentionOffConfirm);
    await act(async () => q('ai-answers-retention-confirm')!.click());
    expect(ipcMock.setRetention).toHaveBeenCalledWith({ retention: 'off' });
  });

  test('ai-answers-opens-in-place', async () => {
    ipcMock.list.mockResolvedValue({ rows: [{ ...SUMMARY, id: 9, query: 'newest' }, SUMMARY], more: false, total: 2 });
    ipcMock.get.mockImplementation(async ({ id }: { id: number }) => ({ ...RECORD, id, query: id === 9 ? 'newest' : RECORD.query }));
    await show(view());
    const picks = () => all('ai-answers-pick');
    // The newest is open, in the row after its question.
    expect(picks().map((pick) => pick.getAttribute('aria-expanded'))).toEqual(['true', 'false']);
    expect(q('ai-answer')!.closest('tr')!.previousElementSibling).toBe(all('ai-answers-row')[0]);
    expect(q('ai-answer')!.closest('tr')!.id).toBe(picks()[0]!.getAttribute('aria-controls'));
    // Another question opens its own; one answer at a time.
    await act(async () => picks()[1]!.click());
    expect(picks().map((pick) => pick.getAttribute('aria-expanded'))).toEqual(['false', 'true']);
    expect(all('ai-answer')).toHaveLength(1);
    expect(q('ai-answer')!.closest('tr')!.previousElementSibling).toBe(all('ai-answers-row')[1]);
    // Gone from the list (a shorter retention deleted it), it closes on the next read.
    ipcMock.list.mockResolvedValue({ rows: [{ ...SUMMARY, id: 9, query: 'newest' }], more: false, total: 1 });
    await act(async () => q('ai-answers-refresh')!.click());
    expect(picks()).toHaveLength(1);
    expect(q('ai-answer')).toBeNull();
    ipcMock.list.mockResolvedValue({ rows: [{ ...SUMMARY, id: 9, query: 'newest' }, SUMMARY], more: false, total: 2 });
    await act(async () => q('ai-answers-refresh')!.click());
    await act(async () => picks()[1]!.click());
    expect(q('ai-answer')).not.toBeNull();
    // Its question closes it.
    await act(async () => picks()[1]!.click());
    expect(q('ai-answer')).toBeNull();
    expect(picks().map((pick) => pick.getAttribute('aria-expanded'))).toEqual(['false', 'false']);
  });

  test('ai-answers-settings-view', async () => {
    await show(view(true));
    expect(q('ai-answers-tab-answers')!.getAttribute('aria-pressed')).toBe('true');
    expect(q('ai-answers-retention')).toBeNull();
    await act(async () => type(q<HTMLInputElement>('ai-answers-query')!, 'green tea'));
    await act(async () => q('ai-answers-tab-settings')!.click());
    expect(q('ai-answers-tab-settings')!.getAttribute('aria-pressed')).toBe('true');
    expect(q('ai-answers-retention')).not.toBeNull();
    // Beside the retention: an answer in a chat follows the chat's.
    expect(document.getElementById(q('ai-answers-retention')!.getAttribute('aria-describedby')!)!.textContent).toBe(AI_ANSWERS_VIEW_TEXT.chatRetentionNote);
    expect(q('ai-answers-query')!.closest('[hidden]')).not.toBeNull();
    // Back: what was typed is still there.
    await act(async () => q('ai-answers-tab-answers')!.click());
    expect(q('ai-answers-retention')).toBeNull();
    expect(q<HTMLInputElement>('ai-answers-query')!.value).toBe('green tea');
    expect(q('ai-answers-query')!.closest('[hidden]')).toBeNull();
    // Opened again, for a question: Answers shows, the question focused.
    await act(async () => q('ai-answers-tab-settings')!.click());
    const { openAiAnswers } = await import('../components/ai-answers/ai-answers-sheet');
    await act(async () => openAiAnswers({ focus: 'ask' }));
    for (let i = 0; i < 3; i++) await act(async () => undefined);
    expect(q('ai-answers-tab-answers')!.getAttribute('aria-pressed')).toBe('true');
    expect(document.activeElement).toBe(q('ai-answers-query'));
  });

  test('ai-answers-enter-asks-first', async () => {
    await show(view(true), 'ask');
    const form = q<HTMLInputElement>('ai-answers-query')!.form!;
    // Nothing typed: Enter asks nothing.
    await act(async () => form.requestSubmit());
    expect(q('ai-answers-confirm')).toBeNull();
    await act(async () => type(q<HTMLInputElement>('ai-answers-query')!, 'green tea'));
    // Enter submits the form: twice still only asks.
    await act(async () => form.requestSubmit());
    await act(async () => form.requestSubmit());
    expect(q('ai-answers-confirm')).not.toBeNull();
    expect(ipcMock.run).not.toHaveBeenCalled();
  });

  test('ai-answers-focus-stays-in-the-sheet', async () => {
    let answer: (value: AiAnswersRunAnswer) => void = () => undefined;
    ipcMock.run.mockImplementation(() => new Promise<AiAnswersRunAnswer>((resolve) => (answer = resolve)));
    await show(view(true), 'ask');
    const settle = async () => {
      for (let i = 0; i < 4; i++) await act(async () => undefined);
    };
    const press = async (testId: string) => {
      q(testId)!.focus();
      await act(async () => q(testId)!.click());
    };
    const send = async () => {
      await press('ai-answers-ask');
      await press('ai-answers-send');
    };
    const ok = (id: number): AiAnswersRunAnswer => ({ status: 'ok', answer: { ...RECORD, id, origin: 'view', query: `question ${id}` } });
    await act(async () => type(q<HTMLInputElement>('ai-answers-query')!, 'green tea'));
    // Cancel: back to the question.
    await press('ai-answers-ask');
    await press('ai-answers-cancel');
    expect(document.activeElement).toBe(q('ai-answers-query'));
    // Send: focus waits on Ask, then goes to the new answer's question.
    await send();
    expect(document.activeElement).toBe(q('ai-answers-ask'));
    await act(async () => answer(ok(8)));
    await settle();
    expect(document.activeElement).toBe(q('ai-answers-pick'));
    expect(document.activeElement!.textContent).toContain('question 8');
    // A refusal: to its words.
    await send();
    await act(async () => answer({ status: 'refused', reason: 'unavailable', note: LEGAL_GATE_NOTE }));
    await settle();
    expect(document.activeElement).toBe(q('ai-answers-status'));
    expect(document.activeElement!.textContent).toBe(LEGAL_GATE_NOTE);
    // Focus the user moved meanwhile stays where they put it, for an answer and for a refusal.
    for (const late of [ok(9), { status: 'refused', reason: 'unavailable', note: LEGAL_GATE_NOTE } as const]) {
      await send();
      q('ai-answers-watch')!.focus();
      await act(async () => answer(late));
      await settle();
      expect(document.activeElement).toBe(q('ai-answers-watch'));
    }
  });

  test('ai-answers-delete-keeps-focus-in-the-sheet', async () => {
    await show(view());
    const press = async (testId: string) => {
      q(testId)!.focus();
      await act(async () => q(testId)!.click());
      for (let i = 0; i < 4; i++) await act(async () => undefined);
    };
    for (const [button, keep, confirm] of [
      ['ai-answers-delete-all', 'ai-answers-delete-all-keep', 'ai-answers-delete-all-confirm'],
      ['ai-answer-delete', 'ai-answer-delete-keep', 'ai-answer-delete-confirm'],
    ] as const) {
      // Asking lands on the way back; Keep returns to the button.
      await press(button);
      expect(document.activeElement, button).toBe(q(keep));
      await press(keep);
      expect(document.activeElement, keep).toBe(q(button));
      // Deleted, or not: focus is on what the sheet says about it.
      ipcMock.deleteAll.mockResolvedValue(false);
      await press(button);
      await press(confirm);
      expect(document.activeElement, confirm).toBe(q('ai-answers-status'));
      expect(document.activeElement!.textContent).not.toBe('');
    }
    // The retention's own question: opens on Keep, then back to its select.
    await act(async () => q('ai-answers-tab-settings')!.click());
    for (const answer of ['ai-answers-retention-keep', 'ai-answers-retention-confirm']) {
      const retention = q<HTMLSelectElement>('ai-answers-retention')!;
      await act(async () => {
        retention.value = 'off';
        retention.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect(document.activeElement, answer).toBe(q('ai-answers-retention-keep'));
      await press(answer);
      expect(document.activeElement, answer).toBe(retention);
    }
  });

  test('ai-answers-unkept-answer-reopens', async () => {
    const settle = async () => {
      for (let i = 0; i < 4; i++) await act(async () => undefined);
    };
    const ask = async (query: string, id: number | null) => {
      ipcMock.run.mockResolvedValue({ status: 'ok', answer: { ...RECORD, id, origin: 'view', query } });
      await act(async () => type(q<HTMLInputElement>('ai-answers-query')!, query));
      await act(async () => q('ai-answers-ask')!.click());
      await act(async () => q('ai-answers-send')!.click());
      await settle();
    };
    const picks = () => all('ai-answers-pick');
    ipcMock.list.mockResolvedValue({ rows: [], more: false, total: 0 });
    await show(view(true, { retention: 'off' }), 'ask');
    await ask('green tea', null);
    // Closed, its question stays, with focus; pressed again it opens again. Nothing kept is asked for.
    picks()[0]!.focus();
    await act(async () => picks()[0]!.click());
    expect(q('ai-answer')).toBeNull();
    expect(picks()[0]!.textContent).toContain('green tea');
    expect(document.activeElement).toBe(picks()[0]);
    await act(async () => q('ai-answers-refresh')!.click());
    await act(async () => picks()[0]!.click());
    expect(q('ai-answer-query')!.textContent).toBe('green tea');
    expect(ipcMock.get).not.toHaveBeenCalled();
    // Another answer takes its place.
    await ask('white tea', null);
    expect(picks().map((pick) => pick.textContent)).toEqual([expect.stringContaining('white tea')]);
    // Closing the sheet lets it go.
    const { closeAiAnswers, openAiAnswers } = await import('../components/ai-answers/ai-answers-sheet');
    await act(async () => closeAiAnswers());
    await act(async () => openAiAnswers({ focus: 'list' }));
    await settle();
    expect(picks()).toHaveLength(0);
  });

  test('ai-answers-sources-without-a-watched-domain', async () => {
    await show(view());
    const cell = () => q('ai-answers-position')!;
    const style = document.createElement('style');
    const css = readFileSync(path.resolve(__dirname, '../ai-answers.css'), 'utf8');
    const drawn = () => [...cell().querySelectorAll('span')].filter((part) => getComputedStyle(part).display !== 'none').map((part) => part.textContent);
    // A watched domain: its place, at any width.
    expect(cell().querySelectorAll('span')).toHaveLength(0);
    await act(async () => type(q<HTMLInputElement>('ai-answers-watch')!, ''));
    // None: the sources have a column of their own…
    const wide = css.replace(/@(container|media)[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
    style.textContent = wide;
    document.head.append(style);
    expect(drawn()).toEqual(['—']);
    // …until the column goes: how many there are stands in for the place.
    const narrow = /@container ai-answers \(width < 520px\) \{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/.exec(css)![1]!;
    style.textContent = wide + narrow;
    expect(drawn()).toEqual([sourcesText(SUMMARY.citedHosts.length)]);
    style.remove();
  });

  test('ai-answers-failed-read-is-said', async () => {
    ipcMock.list.mockResolvedValue(null);
    await show(view());
    // Never read: no verdict about what is kept.
    expect(q('ai-answers-headline')!.textContent).toBe(AI_ANSWERS_VIEW_TEXT.answersTitle);
    expect(q('ai-answers-list-stale')).toBeNull();
    ipcMock.list.mockResolvedValue({ rows: [SUMMARY], more: false, total: 1 });
    await act(async () => q('ai-answers-refresh')!.click());
    expect(q('ai-answers-headline')!.textContent).toBe('Cited in 1 of 1 answer');
    // Read before, not now: the answers stay, marked until a read works, whatever the status line says next.
    ipcMock.list.mockResolvedValue(null);
    await act(async () => q('ai-answers-refresh')!.click());
    expect(q('ai-answers-headline')!.textContent).toBe('Cited in 1 of 1 answer');
    expect(q('ai-answers-list-stale')!.textContent).toBe(AI_ANSWERS_VIEW_TEXT.listStale);
    // The settings last read stay too.
    ipcMock.view.current = null;
    ipcMock.list.mockResolvedValue({ rows: [SUMMARY], more: false, total: 1 });
    await act(async () => q('ai-answers-tab-settings')!.click());
    await act(async () => q('ai-answers-tab-answers')!.click());
    await act(async () => q('ai-answers-refresh')!.click());
    expect(q('ai-answers-list-stale')).toBeNull();
    expect(q('ai-answers-status')!.textContent).toBe(AI_ANSWERS_VIEW_TEXT.settingsUnread);
    await act(async () => q('ai-answers-tab-settings')!.click());
    expect(q('ai-answers-retention')).not.toBeNull();
    // An answer that did not come: gone, or not readable.
    await act(async () => q('ai-answers-tab-answers')!.click());
    ipcMock.get.mockResolvedValue(null);
    if (q('ai-answer') !== null) await act(async () => q('ai-answers-pick')!.click());
    await act(async () => q('ai-answers-pick')!.click());
    expect(q('ai-answers-status')!.textContent).toBe(`${AI_ANSWERS_VIEW_TEXT.settingsUnread} ${AI_ANSWERS_VIEW_TEXT.answerUnread}`);
  });

  test('ai-answers-send-goes-to-the-engine-named', async () => {
    const engines = view(true).engines.map((entry) => (entry.engine === 'chatgpt' ? { ...entry, hasKey: true, usable: true } : entry));
    await show(view(true, { engines, defaultEngine: 'perplexity' }), 'ask');
    ipcMock.run.mockResolvedValue(null);
    await act(async () => type(q<HTMLInputElement>('ai-answers-query')!, 'green tea'));
    await act(async () => q('ai-answers-ask')!.click());
    expect(q('ai-answers-confirm')!.textContent).toContain('Perplexity');
    // Main's default is another by now, and this view may not know it: Send holds main to the one named.
    await act(async () => q('ai-answers-send')!.click());
    expect(ipcMock.run).toHaveBeenLastCalledWith({ query: 'green tea', engine: 'perplexity' });
    // The settings read again while the question waits: it keeps the engine it named.
    await act(async () => q('ai-answers-ask')!.click());
    ipcMock.view.current = view(true, { engines, defaultEngine: 'chatgpt' });
    await act(async () => q('ai-answers-refresh')!.click());
    expect(q('ai-answers-confirm')!.textContent).toContain('Perplexity');
    await act(async () => q('ai-answers-send')!.click());
    expect(ipcMock.run).toHaveBeenLastCalledWith({ query: 'green tea', engine: 'perplexity' });
  });

  test('ai-answers-question-goes-with-its-engine', async () => {
    const engines = view(true).engines.map((entry) => (entry.engine === 'chatgpt' ? { ...entry, hasKey: true, usable: true } : entry));
    await show(view(true, { engines, defaultEngine: 'perplexity' }), 'ask');
    await act(async () => type(q<HTMLInputElement>('ai-answers-query')!, 'green tea'));
    await act(async () => q('ai-answers-ask')!.click());
    // The engine named is switched off while the question waits; another still answers.
    const off = engines.map((entry) => (entry.engine === 'perplexity' ? { ...entry, via: 'off' as const, usable: false } : entry));
    ipcMock.view.current = view(true, { engines: off, defaultEngine: 'perplexity' });
    await act(async () => q('ai-answers-refresh')!.click());
    expect(q('ai-answers-confirm')).toBeNull();
    // On again, it does not come back by itself: Ask asks afresh.
    ipcMock.view.current = view(true, { engines, defaultEngine: 'perplexity' });
    await act(async () => q('ai-answers-refresh')!.click());
    expect(q('ai-answers-confirm')).toBeNull();
    expect(ipcMock.run).not.toHaveBeenCalled();
  });

  test('ai-answers-late-answer-goes-with-the-sheet', async () => {
    let answer: (value: unknown) => void = () => undefined;
    ipcMock.run.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    ipcMock.list.mockResolvedValue({ rows: [], more: false, total: 0 });
    await show(view(true, { retention: 'off' }), 'ask');
    await act(async () => type(q<HTMLInputElement>('ai-answers-query')!, 'a private question'));
    await act(async () => q('ai-answers-ask')!.click());
    await act(async () => q('ai-answers-send')!.click());
    const { closeAiAnswers, openAiAnswers } = await import('../components/ai-answers/ai-answers-sheet');
    await act(async () => closeAiAnswers());
    await act(async () => answer({ status: 'ok', answer: { ...RECORD, id: null, origin: 'view', query: 'a private question' } }));
    await act(async () => openAiAnswers({ focus: 'list' }));
    for (let i = 0; i < 4; i++) await act(async () => undefined);
    expect(all('ai-answers-pick')).toHaveLength(0);
    expect(host.textContent).not.toContain('a private question');
    expect(q('ai-answers-status')!.textContent).toBe('');
  });

  test('ai-answers-read-errors-clear-with-a-good-read', async () => {
    const refresh = async () => {
      await act(async () => q('ai-answers-refresh')!.click());
      for (let i = 0; i < 4; i++) await act(async () => undefined);
    };
    const said = () => q('ai-answers-status')!.textContent;
    await show(view());
    ipcMock.view.current = null;
    ipcMock.list.mockResolvedValue(null);
    await refresh();
    expect(said()).toContain(AI_ANSWERS_VIEW_TEXT.listUnread);
    expect(said()).toContain(AI_ANSWERS_VIEW_TEXT.settingsUnread);
    // Each goes with its own next good read.
    ipcMock.list.mockResolvedValue({ rows: [SUMMARY], more: false, total: 1 });
    await refresh();
    expect(said()).toBe(AI_ANSWERS_VIEW_TEXT.settingsUnread);
    ipcMock.view.current = view();
    await refresh();
    expect(said()).toBe('');
    // More read after a failed refresh does not answer for the rows already there; a failed Show more says so, and
    // marks none of them.
    const first = { rows: [{ ...SUMMARY, id: 9 }], more: true, total: 3 };
    ipcMock.list.mockResolvedValue(first);
    await refresh();
    ipcMock.list.mockResolvedValue(null);
    await refresh();
    ipcMock.list.mockResolvedValue({ rows: [{ ...SUMMARY, id: 8 }], more: true, total: 3 });
    await act(async () => q('ai-answers-more')!.click());
    expect(said()).toBe(AI_ANSWERS_VIEW_TEXT.listUnread);
    expect(q('ai-answers-list-stale')).not.toBeNull();
    ipcMock.list.mockResolvedValue(first);
    await refresh();
    ipcMock.list.mockResolvedValue(null);
    await act(async () => q('ai-answers-more')!.click());
    expect(said()).toBe(AI_ANSWERS_VIEW_TEXT.listUnread);
    expect(q('ai-answers-list-stale')).toBeNull();
    ipcMock.list.mockResolvedValue({ rows: [SUMMARY], more: false, total: 1 });
    await act(async () => q('ai-answers-more')!.click());
    expect(said()).toBe('');
    await refresh();
    // The refreshes closed the answer that was open: it was not in their lists.
    await act(async () => q('ai-answers-pick')!.click());
    // What an action said stays beside a failed read, and after it clears.
    ipcMock.list.mockResolvedValue(null);
    await act(async () => q('ai-answer-delete')!.click());
    await act(async () => q('ai-answer-delete-confirm')!.click());
    for (let i = 0; i < 4; i++) await act(async () => undefined);
    expect(said()).toContain('Answer deleted.');
    expect(said()).toContain(AI_ANSWERS_VIEW_TEXT.listUnread);
    ipcMock.list.mockResolvedValue({ rows: [], more: false, total: 0 });
    await refresh();
    expect(said()).toBe('Answer deleted.');
  });

  test('ai-answers-show-more-keeps-focus-in-the-sheet', async () => {
    ipcMock.list.mockImplementation(async ({ beforeId }: { beforeId?: number }) => (beforeId === undefined ? { rows: [{ ...SUMMARY, id: 9 }], more: true, total: 2 } : { rows: [{ ...SUMMARY, id: 7, query: 'an older question' }], more: false, total: 2 }));
    await show(view());
    q('ai-answers-more')!.focus();
    await act(async () => q('ai-answers-more')!.click());
    // The last ones came and the button went: on the first of them.
    expect(q('ai-answers-more')).toBeNull();
    expect(document.activeElement).toBe(all('ai-answers-pick')[1]);
    expect(document.activeElement!.textContent).toContain('an older question');
  });

  test('ai-answers-kept-status', async () => {
    // Not kept with retention off: "Shown, not kept"; not kept otherwise: it could not be kept.
    ipcMock.run.mockResolvedValue({ status: 'ok', answer: { ...RECORD, id: null, origin: 'view', query: 'green tea' } });
    const ask = async () => {
      await act(async () => type(q<HTMLInputElement>('ai-answers-query')!, 'green tea'));
      await act(async () => q('ai-answers-ask')!.click());
      await act(async () => q('ai-answers-send')!.click());
      for (let i = 0; i < 3; i++) await act(async () => undefined);
    };
    await show(view(true, { retention: 'off' }), 'ask');
    await ask();
    expect(q('ai-answers-status')!.textContent).toBe(AI_ANSWERS_VIEW_TEXT.shownNotKept);
    act(() => root.unmount());
    root = createRoot(host);
    await show(view(true), 'ask');
    await ask();
    expect(q('ai-answers-status')!.textContent).toBe(AI_ANSWERS_VIEW_TEXT.notKept);
    // The unkept answer shows, with no Delete.
    expect(q('ai-answer-query')!.textContent).toContain('green tea');
    expect(q('ai-answer-delete')).toBeNull();
    // It is no kept answer: a row of its own on top, not counted.
    expect(all('ai-answers-row')).toHaveLength(2);
    expect(all('ai-answers-row')[0]!.textContent).toContain('green tea');
    expect(q('ai-answers-headline')!.textContent).toBe('Cited in 1 of 1 answer');
  });
});
