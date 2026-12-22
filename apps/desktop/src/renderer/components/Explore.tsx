import { Fragment, useState } from 'react';
import { skippedHeadingLevels } from '@app/seo-core';
import { EXPLORE_FROST } from '@app/specs/help.spec';
import { requestAgentPanel } from '../agent-palette';
import { requestHelpSheet } from '../help-palette';
import { CheckCircleIcon } from '../icons';
import { useGscStatus } from '../settings-hooks';
import { requestSettings } from '../settings-open';
import { openProjects } from './changes/projects-sheet';
import { Chip } from './Chips';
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
    <div className="explore-tools" role="group" aria-label="Optional tools">
      <button type="button" className="explore-link" onClick={() => openProjects()}>Projects</button>
      <button type="button" className="explore-link" onClick={() => requestHelpSheet('shortcuts')}>Keyboard shortcuts</button>
      <button type="button" className="explore-link" data-testid="explore-privacy" onClick={() => requestSettings('telemetry')}>Privacy and telemetry</button>
      <button type="button" className="explore-link" onClick={openAgentSettings}>Agent Settings</button>
      {gsc?.configured ? (
        <button type="button" className="explore-link" data-testid="explore-gsc" onClick={() => requestSettings('search-console')}>Search Console</button>
      ) : null}
    </div>
  );
}

type Headings = ReturnType<typeof sampleHeadings>;

/** The level heading `i` should have had: one under the heading before it, when it skips one. */
function expectedLevel(headings: Headings, i: number): number | null {
  const pair = headings.slice(Math.max(0, i - 1), i + 1);
  return skippedHeadingLevels(pair).length > 0 ? pair[0]!.level + 1 : null;
}

function Outline({ headings }: { readonly headings: Headings }) {
  return (
    <ul className="explore-outline" aria-label="Heading outline">
      {headings.map(({ level, text }, i) => {
        const missing = expectedLevel(headings, i);
        return (
          <Fragment key={text}>
            {missing === null ? null : <li data-level={missing} data-missing="true"><span className="explore-level">H{missing}</span>Missing level</li>}
            <li data-level={level}><span className="explore-level">H{level}</span>{text}</li>
          </Fragment>
        );
      })}
    </ul>
  );
}

function SampleAudit({ headings, toggleFix, close }: { readonly headings: Headings; readonly toggleFix: () => void; readonly close: () => void }) {
  const skipped = skippedHeadingLevels(headings).length > 0;
  const [showLevels, setShowLevels] = useState(true);
  const browse = () => {
    close();
    document.querySelector<HTMLInputElement>('[data-testid="address"]')?.focus();
  };
  return (
    <div className="explore">
      <p className="help-note">Try a heading check. Changes stay on this sample page.</p>
      <div className="explore-workspace">
        <section className="explore-check" aria-label="Heading order">
          <div className="explore-result" data-testid="sample-result" aria-live="polite" aria-atomic="true">
            <h2>{skipped ? 'Heading level skipped' : <><CheckCircleIcon /> Headings are in order</>}</h2>
            <Outline headings={headings} />
            <p>
              {skipped
                ? 'The title is H1, but “Choose the grind” skips to H3. Use H2 so screen readers announce both steps at the same level.'
                : 'Both steps are now H2 headings under the H1 title. On a real page, apply the fix in your site editor.'}
            </p>
          </div>
          <button type="button" className="explore-button" data-testid="sample-fix" onClick={toggleFix}>
            {skipped ? 'Try fix' : 'Undo fix'}
          </button>
        </section>
        <div className="explore-page">
          <div className="explore-bar">
            <span>Sample page</span>
            <Chip pressed={showLevels} data-testid="sample-highlight" onClick={() => setShowLevels(!showLevels)}>Show headings</Chip>
          </div>
          <article data-testid="sample-article" aria-label="Sample page">
            {headings.map(({ level, text, body }, i) => {
              const Heading = `h${level}` as const;
              const expected = showLevels ? expectedLevel(headings, i) : null;
              return (
                <div key={text} className="explore-part" data-skipped={expected !== null}>
                  <div className="explore-heading">
                    {showLevels && expected === null ? <span className="explore-level" aria-hidden="true">H{level}</span> : null}
                    <Heading>{text}</Heading>
                    {expected === null ? null : <span className="explore-mark">H{level}, expected H{expected}</span>}
                  </div>
                  <p>{body}</p>
                </div>
              );
            })}
          </article>
        </div>
      </div>
      <footer className="explore-footer">
        <button type="button" className="panel-button" data-testid="explore-browse" onClick={browse}>Enter a web address</button>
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
