import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { queryChecklist, type ContentReport, type NgramRow, type SeoAudit } from '@app/seo-core';
import type { TabState } from '@app/specs/browser.spec';
import {
  CONTENT_LIMITS,
  NGRAM_PLACES,
  NGRAM_SIZES,
  READABILITY_UNAVAILABLE_MESSAGES,
  SENTENCE_LIMITS,
  STOP_WORD_LANGUAGES,
  TARGET_QUERY_MAX_CHARS,
  TARGET_QUERY_PLACE_LABELS,
  type NgramPlace,
  type NgramSize,
  type QueryPresence,
} from '@app/specs/seo-content.spec';
import { cancelTargetQueryFocus, contentPaletteSources, documentKey, onTargetQueryFocus, takeTargetQueryFocus } from '../../content-palette';
import { capQuery, countLabel, difficultSentenceItems, keyphraseToggle, ngramBar, ratio, readabilityView, sentenceStatsView } from '../../content-view';
import { clearAllContentNotes, copySnippetHtml, useContentNotes } from '../../hooks/useContentNotes';
import { registerPaletteActions } from '../../palette/registry';
import { CloseIcon, HighlightIcon } from '../../icons';
import { actions } from '../../ipc';
import { Flash, HighlightToggle, useFlash } from './actions';
import { AiChecksQuality } from './AiChecksCard';
import { ContentGscTargets } from './ContentGscTargets';
import { AbsentGlyph, BarsIcon, BookIcon, PartialGlyph, PresentGlyph, TargetIcon, TrashIcon, UnknownGlyph } from './content-icons';
import { PageText, Section } from './parts';
import { KeptDetails, useKept } from './SheetSection';
import { SnippetEditor, type Device } from './SnippetEditor';

// Content (spec `seo-content.spec.ts`; acceptance `seo-content.feature.md`, Panel), in four views: the snippet
// preview and drafts, the target query checklist, the page's n-grams and its readability (the
// language's formula, sentence statistics and the difficult sentences, which the page highlight
// can box: main reads them from its own audit; each n-gram, and the saved target query, can box every
// whole-word occurrence on the page: the chrome names the phrase, main checks it), with Search Console's queries for the page and the
// target query's pages when connected (`ContentGscTargets`), and the AI checks' "Quality" row
// (`AiChecksQuality`, labelled AI judgment). All of it is information: nothing here is scored,
// and counts are never pass or fail. Page-derived text is React text only (`PageText`, `<bdi>`);
// bars are SVG attributes, never `style`.

// The command palette's Content actions (`content-palette.ts`), once per module instance.
const unregisterPaletteActions = registerPaletteActions(...contentPaletteSources({ copySnippetHtml, clearAllNotes: clearAllContentNotes }));
import.meta.hot?.dispose(unregisterPaletteActions);

const PLACE_SHORT: Readonly<Record<NgramPlace, [string, string]>> = {
  title: ['T', 'Title'],
  h1: ['H1', 'H1'],
  description: ['D', 'Meta description'],
  url: ['U', 'URL'],
};
const SIZE_LABEL: Readonly<Record<NgramSize, string>> = { 1: '1 word', 2: '2 words', 3: '3 words' };
/** `unknown`: none of the terms, in a place that was not read to its end. */
type Presence = QueryPresence | 'unknown';
const PRESENCE_LABEL: Readonly<Record<Presence, string>> = { all: 'All terms', some: 'Some terms', none: 'No terms', unknown: 'Not known' };
const PRESENCE_GLYPH = { all: PresentGlyph, some: PartialGlyph, none: AbsentGlyph, unknown: UnknownGlyph } as const;
/** What a place says of itself, when a word that is not in it may only not have been read. */
const READ_LABEL = { none: 'not read', part: 'read in part' } as const;

function SectionTitle({ icon: Icon, text }: { readonly icon: typeof BookIcon; readonly text: string }) {
  return (
    <span className="seo-content-heading">
      <Icon />
      {text}
    </span>
  );
}

/**
 * Turns the `keyphrase` overlay on for `phrase` (main boxes it only if it is one of its audit's n-grams
 * or the page's stored target query), or off when it shows that phrase. `before`: runs first (the
 * target query's pending save). `compact`: the n-gram rows' icon-only button.
 */
function KeyphraseToggle({ tab, phrase, label, testId, compact = false, before }: { readonly tab: TabState; readonly phrase: string; readonly label: string; readonly testId: string; readonly compact?: boolean; readonly before?: () => Promise<void> }) {
  const toggle = keyphraseToggle(tab, phrase);
  if (!toggle.available) return null;
  const run = async () => {
    await before?.();
    const next = toggle.next;
    await (next.mode === 'off' ? actions.setHighlight(tab.id, 'off') : actions.setHighlight(tab.id, 'keyphrase', next.phrase));
  };
  return (
    <button
      type="button"
      className={compact ? 'seo-ngram-highlight' : 'seo-toggle'}
      data-testid={testId}
      aria-pressed={toggle.pressed}
      aria-label={compact ? label : undefined}
      title={toggle.pressed ? 'Remove the outlines from the page' : compact ? label : 'Outline it on the page, every whole-word occurrence'}
      onClick={() => void run()}
    >
      <HighlightIcon />
      {compact ? null : <span>{label}</span>}
    </button>
  );
}

function TargetQuery({ audit, tab, query, loaded, onChange, flush, onAsked }: { /** The palette asked for the field: the Query view shows. */ readonly onAsked: () => void; readonly audit: SeoAudit; readonly tab: TabState; readonly query: string; readonly loaded: boolean; readonly onChange: (query: string) => void; readonly flush: () => Promise<void> }) {
  const checks = queryChecklist(query, audit.content.fields, audit.content.language.code);
  // The palette's "Set target query…": focus the field once it takes input (now, or when it is ready).
  const field = useRef<HTMLInputElement>(null);
  const [asked, setAsked] = useState(0);
  const page = documentKey(tab);
  useEffect(() => {
    if (!loaded) return;
    const focus = () => {
      if (!takeTargetQueryFocus(page)) return;
      onAsked();
      setAsked((n) => n + 1);
    };
    focus();
    return onTargetQueryFocus(focus);
  }, [loaded, page]);
  // Once the view that holds it shows: a hidden field takes no focus.
  useLayoutEffect(() => {
    if (asked > 0) field.current?.focus();
  }, [asked]);
  return (
    <div className="seo-query" data-testid="seo-query">
      <label className="seo-search seo-query-field">
        <TargetIcon />
        <input
          ref={field}
          type="search"
          className="seo-search-input"
          data-testid="seo-query-input"
          placeholder="Type the query this page should answer"
          aria-label="Target query"
          value={query}
          maxLength={TARGET_QUERY_MAX_CHARS}
          disabled={!loaded}
          spellCheck={false}
          onChange={(event) => onChange(capQuery(event.target.value))}
        />
        {query !== '' ? (
          <button
            type="button"
            className="seo-query-clear"
            data-testid="seo-query-clear"
            aria-label="Clear the target query"
            onClick={() => {
              onChange('');
              // The button goes with the text.
              field.current?.focus();
            }}
          >
            <CloseIcon />
          </button>
        ) : null}
      </label>
      {loaded && query.trim() !== '' ? (
        <div className="seo-panel-tools">
          {/* Saved first: main boxes the query only as it stored it. */}
          <KeyphraseToggle tab={tab} phrase={query.trim()} label="Highlight on page" testId="seo-query-highlight" before={flush} />
        </div>
      ) : null}
      {checks.length === 0 ? (
        <p className="seo-note">Where the query’s words appear on the page. Stored on this computer for this address only.</p>
      ) : (
        <>
          <ul className="seo-query-list" data-testid="seo-query-checklist">
            {checks.map((check) => {
              const read = audit.content.fieldsRead[check.place];
              const presence: Presence = check.presence === 'none' && read !== 'full' ? 'unknown' : check.presence;
              const Glyph = PRESENCE_GLYPH[presence];
              const absent = read === 'full' ? 'Not present' : read === 'none' ? 'Not read' : 'Not found in the part read';
              return (
                <li key={check.place} className="seo-query-row" data-testid="seo-query-place" data-place={check.place} data-presence={presence} data-phrase={check.phrase}>
                  <span className="seo-query-glyph" data-presence={presence} title={PRESENCE_LABEL[presence]}>
                    <Glyph />
                  </span>
                  <span className="seo-query-place">{TARGET_QUERY_PLACE_LABELS[check.place]}</span>
                  <span className="seo-query-terms">
                    {check.terms.map((term) => (
                      <span key={term.term} className="seo-query-term" data-present={term.present || (read === 'full' ? false : 'unknown')} title={term.present ? 'Present' : absent}>
                        <bdi dir="auto">{term.term}</bdi>
                      </span>
                    ))}
                    {check.presence !== 'all' && read !== 'full' ? (
                      <span className="seo-query-phrase" data-testid="seo-query-unread">
                        {READ_LABEL[read]}
                      </span>
                    ) : null}
                    {check.phrase && check.terms.length > 1 ? <span className="seo-query-phrase">exact phrase</span> : null}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="seo-note">A checklist, not a score: frost never rates a page on its keywords.</p>
        </>
      )}
    </div>
  );
}

/** The places a phrase is in; of the others, those it is not in, and those that were not read to their end. */
function phrasePlaces(row: NgramRow, read: ContentReport['fieldsRead']): string {
  const names = (places: readonly NgramPlace[]) => places.map((place) => PLACE_SHORT[place][1]).join(', ');
  const unknown = NGRAM_PLACES.filter((place) => !row.in[place] && read[place] !== 'full');
  const found = names(NGRAM_PLACES.filter((place) => row.in[place])) || `none of ${names(NGRAM_PLACES.filter((place) => !unknown.includes(place)))}`;
  return `In: ${found}${unknown.length > 0 ? `; not known: ${names(unknown)}` : ''}`;
}

function NgramTable({ content, size, tab }: { readonly content: ContentReport; readonly size: NgramSize; readonly tab: TabState }) {
  const rows = content.ngrams[size];
  const read = content.fieldsRead;
  if (rows.length === 0) {
    const where = content.truncated ? ' in the part read' : '';
    return <p className="seo-empty-line">{content.truncated && content.words === 0 ? 'Words not counted.' : size === 1 ? `No words to count ${where === '' ? 'on this page' : 'in the part read'}.` : `No ${SIZE_LABEL[size]} phrase appears twice${where}.`}</p>;
  }
  const max = rows[0]!.count;
  return (
    <ol className="seo-ngrams" data-testid="seo-ngrams" data-size={size}>
      {rows.map((row) => (
        <li key={row.terms.join('\u0000')} className="seo-ngram" data-testid="seo-ngram">
          <PageText value={row.text} className="seo-ngram-text" testId="seo-ngram-text" />
          <span className="seo-ngram-count" data-testid="seo-ngram-count">
            {row.count.toLocaleString('en-US')}
          </span>
          <svg className="seo-ngram-bar" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <rect className="seo-ngram-track" x="0" y="0" width="100" height="4" rx="2" />
            <rect className="seo-ngram-fill" x="0" y="0" width={ngramBar(row.count, max)} height="4" rx="2" />
          </svg>
          <span className="seo-ngram-places" role="img" aria-label={phrasePlaces(row, read)}>
            {NGRAM_PLACES.map((place) => (
              <span key={place} className="seo-ngram-place" data-place={place} data-present={row.in[place] || (read[place] === 'full' ? false : 'unknown')} title={!row.in[place] && read[place] !== 'full' ? `${PLACE_SHORT[place][1]} ${READ_LABEL[read[place]]}` : `${row.in[place] ? 'In' : 'Not in'} the ${PLACE_SHORT[place][1]}`} aria-hidden="true">
                {PLACE_SHORT[place][0]}
              </span>
            ))}
          </span>
          <KeyphraseToggle tab={tab} phrase={row.text} label={`Highlight “${row.text}” on the page`} testId="seo-ngram-highlight" compact />
        </li>
      ))}
    </ol>
  );
}

function Ngrams({ audit, tab }: { readonly audit: SeoAudit; readonly tab: TabState }) {
  const [size, setSize] = useKept<NgramSize>('phrase-length', 1);
  const { content } = audit;
  const language = content.language;
  const languageLine =
    language.code === null
      ? 'Language unknown: no stop-words removed.'
      : `Language ${language.code} (${language.source})${language.stopWords ? ': common words removed.' : `: frost has no stop-word list for it (only ${STOP_WORD_LANGUAGES.join(', ')}), so common words are counted.`}`;
  return (
    <div className="seo-ngram-panel">
      <div className="seo-segmented" role="group" aria-label="Phrase length">
        {NGRAM_SIZES.map((n) => (
          <button key={n} type="button" className="seo-segment" data-testid="seo-ngram-size" data-size={n} aria-pressed={size === n} onClick={() => setSize(n)}>
            {SIZE_LABEL[n]}
            {/* None found in a part is not none. */}
            <span className="seo-segment-count">{content.truncated && content.ngrams[n].length === 0 ? '–' : content.ngrams[n].length}</span>
          </button>
        ))}
      </div>
      <div className="seo-ngram-legend" aria-hidden="true">
        {NGRAM_PLACES.map((place) => (
          <span key={place}>
            <span className="seo-ngram-place" data-present="true">
              {PLACE_SHORT[place][0]}
            </span>{' '}
            {PLACE_SHORT[place][1]}
          </span>
        ))}
      </div>
      <NgramTable content={content} size={size} tab={tab} />
      <p className="seo-note" data-testid="seo-ngram-language">
        {languageLine}
      </p>
      <p className="seo-note">
        The {CONTENT_LIMITS.ngramRows} most frequent of {countLabel(content.words, 'word', 'words')} read{content.truncated ? ' (the page’s text was longer: counts are of the part read)' : ''}. Counts are information, not targets.
      </p>
    </div>
  );
}

function Readability({ audit }: { readonly audit: SeoAudit }) {
  const r = audit.content.readability;
  if (r.status !== 'ok') {
    return (
      <p className="seo-empty-line seo-readability-na" data-testid="seo-readability" data-status="not-available" data-reason={r.reason}>
        {r.reason === 'too-short' && audit.content.truncated ? 'Not available: too little text was read to score.' : READABILITY_UNAVAILABLE_MESSAGES[r.reason]}
      </p>
    );
  }
  const view = readabilityView(r);
  const shown = Math.max(0, Math.min(100, r.score));
  return (
    <div className="seo-readability" data-testid="seo-readability" data-status="ok" data-formula={r.formula}>
      <div className="seo-readability-score">
        <span className="seo-readability-value" data-testid="seo-readability-score">
          {view.score}
        </span>
        <span className="seo-readability-band" data-testid="seo-readability-band">
          {view.band}
        </span>
        <span className="seo-readability-formula" data-testid="seo-readability-formula">
          {view.formula}
        </span>
      </div>
      <svg className="seo-readability-scale" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <rect className="seo-readability-track" x="0" y="2" width="100" height="4" rx="2" />
        <rect className="seo-readability-marker" x={Math.min(98.5, shown)} y="0" width="1.5" height="8" rx="0.75" />
      </svg>
      <div className="seo-readability-ends" aria-hidden="true">
        <span>Harder</span>
        <span>Easier</span>
      </div>
      <dl className="seo-readability-stats">
        <div>
          <dt>Words</dt>
          <dd>{r.words.toLocaleString('en-US')}</dd>
        </div>
        <div>
          <dt>Words per sentence</dt>
          <dd>{ratio(r.words, r.sentences)}</dd>
        </div>
        <div>
          <dt>Syllables per word</dt>
          <dd>{ratio(r.syllables, r.words)}</dd>
        </div>
      </dl>
      <p className="seo-note">{view.formula}, the published formula for the page’s language. Syllables are estimated by rule, so treat the score as a guide.{audit.content.truncated ? ' The page’s text was longer: the score is of the part read.' : ''}</p>
    </div>
  );
}

/** Sentence statistics and the difficult sentences (excerpts are page text: inert `PageText`), with the page highlight's toggle. */
function Sentences({ audit, tab }: { readonly audit: SeoAudit; readonly tab: TabState }) {
  const report = audit.content.sentences;
  const stats = sentenceStatsView(report);
  if (stats === null) return null;
  const difficult = difficultSentenceItems(report);
  return (
    <div className="seo-sentences" data-testid="seo-sentences">
      <dl className="seo-readability-stats" data-testid="seo-sentence-stats">
        {stats.map((row) => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      {difficult === null ? (
        <p className="seo-note" data-testid="seo-difficult-none">
          No difficult sentences{audit.content.truncated ? ' in the part read' : ''}.
        </p>
      ) : (
        <div className="seo-difficult" data-testid="seo-difficult-sentences">
          <div className="seo-difficult-head">
            <h4 className="seo-difficult-title" data-testid="seo-difficult-heading">
              {difficult.heading}
            </h4>
            <HighlightToggle tab={tab} mode="sentences" label="Highlight on page" testId="seo-highlight-sentences" />
          </div>
          <ol className="seo-difficult-list">
            {difficult.items.map((item, index) => (
              <li key={index} className="seo-difficult-row" data-testid="seo-difficult-sentence" data-reason={item.reason}>
                <PageText value={item.text} className="seo-difficult-text" testId="seo-difficult-text" lines={3} />
                <span className="seo-difficult-meta">
                  <span className="seo-difficult-chip" data-reason={item.reason}>
                    {item.chip}
                  </span>
                  <span className="seo-difficult-words">{item.words}</span>
                </span>
              </li>
            ))}
          </ol>
          {difficult.more !== null ? (
            <p className="seo-note" data-testid="seo-difficult-more">
              {difficult.more}
            </p>
          ) : null}
        </div>
      )}
      <p className="seo-note">Long sentences have more than {SENTENCE_LIMITS.longSentenceWords} words; complex ones score below {SENTENCE_LIMITS.difficultSentenceScore} on their own. Information, not a rule.</p>
    </div>
  );
}

const VIEWS = [
  { id: 'snippet', label: 'Preview' },
  { id: 'query', label: 'Query' },
  { id: 'ngrams', label: 'Phrases' },
  { id: 'readability', label: 'Readability' },
] as const;
type ContentView = (typeof VIEWS)[number]['id'];

/**
 * `notesGeneration`: main's notes generation (`BrowserState.contentNotesGeneration`); a change resets the
 * notes. `destination`: the section (its test id) another panel's button leads to: its view shows first.
 * `device`: the one the button spoke of, for Preview.
 */
export function Content({ audit, tab, notesGeneration, destination, device }: { readonly device?: Device; readonly audit: SeoAudit; readonly tab: TabState; readonly notesGeneration?: number; readonly destination?: string }) {
  const [message, flash] = useFlash();
  const notes = useContentNotes(audit.url, notesGeneration);
  const [view, setView] = useKept<ContentView>('content-view', 'snippet', VIEWS.find(({ id }) => destination === `seo-content-${id}`)?.id);
  return (
    <div className="seo-content" data-testid="seo-content">
      {/* Every view stays mounted: a draft, a device or a phrase length outlives a switch. */}
      <div className="seo-segmented sheet-segments" role="group" aria-label="Writing tools">
        {VIEWS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className="seo-segment"
            data-testid="seo-content-view"
            data-view={id}
            aria-pressed={view === id}
            onClick={() => {
              cancelTargetQueryFocus();
              setView(id);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {/* Keyed by the page: a draft selected on one page is never shown against another. */}
      <SnippetEditor key={audit.url} lead={destination === 'seo-content-snippet' ? device : undefined} hidden={view !== 'snippet'} audit={audit} tab={tab} notes={notes} flash={flash} />
      <Section title="Target query" testId="seo-content-query" hidden={view !== 'query'}>
        <TargetQuery audit={audit} tab={tab} query={notes.query} loaded={notes.loaded} onChange={notes.setQuery} flush={notes.flush} onAsked={() => setView('query')} />
        {/* Search Console's queries and the query→page check: nothing at all unless connected. */}
        <ContentGscTargets url={audit.url} notes={notes} />
      </Section>
      <Section title="Frequent words and phrases" badge={<SectionTitle icon={BarsIcon} text="info only" />} testId="seo-content-ngrams" hidden={view !== 'ngrams'}>
        {audit.content.available ? <Ngrams audit={audit} tab={tab} /> : <p className="seo-empty-line">frost could not read this page’s text.</p>}
      </Section>
      <Section title="Readability" badge={<SectionTitle icon={BookIcon} text="info only" />} testId="seo-content-readability" hidden={view !== 'readability'}>
        <Readability audit={audit} />
        <Sentences audit={audit} tab={tab} />
      </Section>
      {/* The AI's quality judgment and suggested target (Phase 9 Task 11): one line while AI checks are off. */}
      <AiChecksQuality url={audit.url} tab={tab} notes={notes} />
      <KeptDetails id="content-notes" className="sheet-details" data-testid="seo-content-notes">
        <summary>
          Local notes and drafts <strong>On this computer</strong>
        </summary>
        <p className="seo-note seo-notes-line">Target queries and drafts are kept on this computer, for every page you wrote them for. Clear Browsing Data keeps them unless you tick its box.</p>
        <div className="seo-panel-tools">
          <button
            type="button"
            className="seo-toggle seo-toggle-danger"
            data-testid="seo-notes-delete-all"
            onClick={() => void clearAllContentNotes().then((deleted) => flash(deleted ? 'Every content note deleted' : 'Nothing was deleted'))}
          >
            <TrashIcon />
            <span>Delete all notes…</span>
          </button>
        </div>
      </KeptDetails>
      <Flash message={message} testId="seo-content-flash" />
    </div>
  );
}
