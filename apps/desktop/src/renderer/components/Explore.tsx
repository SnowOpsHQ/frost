import { useState } from 'react';
import { skippedHeadingLevels } from '@app/seo-core';
import { EXPLORE_FROST } from '@app/specs/help.spec';
import { requestAgentPanel } from '../agent-palette';
import { requestHelpSheet } from '../help-palette';
import { CheckCircleIcon, HighlightIcon, InfoGlyph } from '../icons';
import { useGscStatus } from '../settings-hooks';
import { requestSettings } from '../settings-open';
import { openProjects } from './changes/projects-sheet';
import { Section } from './seo/parts';
import { HelpSheetFrame, type HelpSheetProps, useHelpSheet } from './ShortcutsView';

// The article, the real heading check and Overview all read this same small, local document.
function sampleHeadings(fixed: boolean) {
  return [
    { level: 1, text: 'Cold brew at home', body: 'All you need is a jar, your favorite coffee and a little patience.' },
    { level: fixed ? 2 : 3, text: 'Choose the grind', body: 'Use coarsely ground beans for a smoother cup.' },
    { level: 2, text: 'Steep overnight', body: 'Add cold water, cover the jar and strain in the morning.' },
  ] as const;
}

function OptionalTools({ close }: { readonly close: () => void }) {
  const gsc = useGscStatus();
  const openAgentSettings = () => {
    close();
    requestAgentPanel({ kind: 'settings' });
  };
  return (
    <details className="explore-tools">
      <summary>Optional tools</summary>
      <div className="explore-actions">
        <button type="button" className="explore-link" onClick={() => openProjects()}>Projects</button>
        <button type="button" className="explore-link" onClick={() => requestHelpSheet('shortcuts')}>Keyboard shortcuts</button>
        <button type="button" className="explore-link" data-testid="explore-privacy" onClick={() => requestSettings('telemetry')}>Privacy and telemetry</button>
        <button type="button" className="explore-link" onClick={openAgentSettings}>Agent Settings</button>
        {gsc?.configured ? (
          <button type="button" className="explore-link" data-testid="explore-gsc" onClick={() => requestSettings('search-console')}>Search Console</button>
        ) : null}
      </div>
    </details>
  );
}

function SampleAudit({ headings, toggleFix, close }: { readonly headings: ReturnType<typeof sampleHeadings>; readonly toggleFix: () => void; readonly close: () => void }) {
  const skipped = skippedHeadingLevels(headings).length > 0;
  // If the user went straight to the fix, reveal what changed. An explicit choice always wins.
  const [showLevels, setShowLevels] = useState<boolean>();
  const highlighted = showLevels ?? !skipped;
  const browse = () => {
    close();
    document.querySelector<HTMLInputElement>('[data-testid="address"]')?.focus();
  };
  return (
    <div className="explore">
      <p className="help-note">Try a heading check. Changes stay on this sample page.</p>
      <div className="explore-preview">
        <header className="explore-bar">
          <span>Sample page</span>
          <button type="button" className="explore-link" data-testid="sample-highlight" aria-pressed={highlighted} onClick={() => setShowLevels(!highlighted)}>
            <HighlightIcon />
            {highlighted ? 'Hide headings' : 'Show headings'}
          </button>
        </header>
        <article className="explore-article" data-testid="sample-article" aria-label="Sample page">
          {headings.map(({ level, text, body }) => {
            const Heading = `h${level}` as const;
            return (
              <div key={text}>
                <Heading className="explore-heading" data-highlighted={highlighted}>
                  {highlighted ? <span aria-hidden="true">H{level}</span> : null}
                  {text}
                </Heading>
                <p>{body}</p>
              </div>
            );
          })}
        </article>
      </div>
      <section className="explore-check" aria-label="Heading order">
        <div className="explore-result" data-testid="sample-result" aria-live="polite" aria-atomic="true">
          {skipped ? (
            <>
              <h2><InfoGlyph /> Heading level skipped</h2>
              <p>The title is H1, but “Choose the grind” skips to H3. Use H2 so screen readers announce both steps at the same level.</p>
            </>
          ) : (
            <>
              <h2><CheckCircleIcon className="explore-success" /> Headings are in order</h2>
              <p>Both steps are now H2 headings under the H1 title. On a real page, apply the fix in your site editor.</p>
            </>
          )}
        </div>
        <button type="button" className="explore-button" data-testid="sample-fix" onClick={toggleFix}>
          {skipped ? 'Try fix' : 'Undo fix'}
        </button>
      </section>
      <footer className="explore-footer">
        <button type="button" className="explore-link" data-testid="explore-browse" onClick={browse}>Enter a web address</button>
        <OptionalTools close={close} />
      </footer>
    </div>
  );
}

/** Share only this sheet's example with the blank tab's Overview. Never replace a real page's audit. */
export function useExplore(props: HelpSheetProps) {
  const { open, focusSeq, close } = useHelpSheet('explore', props);
  const [fixedAt, setFixedAt] = useState<number | null>(null);
  if (!open) return { sheet: null, outline: null };
  const fixed = fixedAt === focusSeq;
  const headings = sampleHeadings(fixed);
  return {
    sheet: (
      <HelpSheetFrame testId="explore-view" title={EXPLORE_FROST.title} closeLabel={EXPLORE_FROST.close} focusSeq={focusSeq} onClose={close}>
        <SampleAudit key={focusSeq} headings={headings} toggleFix={() => setFixedAt(fixed ? null : focusSeq)} close={close} />
      </HelpSheetFrame>
    ),
    outline: (
      <Section title="Sample headings" testId="sample-outline">
        <ol className="seo-outline">
          {headings.map(({ level, text }) => (
            <li key={text} className={`seo-outline-item seo-outline-level-${level}`}>
              <span className="seo-tag" data-level={level}>H{level}</span>
              {text}
            </li>
          ))}
        </ol>
      </Section>
    ),
  };
}
