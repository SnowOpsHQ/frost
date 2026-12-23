import { AI_ANSWER_ORIGIN_LABELS, AI_ANSWERS_VIEW_TEXT as TEXT } from '@app/specs/ai-answers.spec';
// Type-only from the Zod spec (its schemas must stay out of this bundle: strict Trusted Types).
import type { AiAnswerRecord } from '@app/specs/ai-answers.schema';
import { answerParagraphs, citationRows, domainGroups, engineLabel, viaLabel, whenText } from '../../ai-answers-view';
import { useInlineConfirm } from '../../hooks/useInlineConfirm';
import { OpenTabIcon } from '../../icons';

// One AI answer, open under its question (Phase 12 Task 9; acceptance `ai-answers.feature.md`, Renderer; plan Global constraints
// "Untrusted text"). Everything from the engine is React text: the answer in plain paragraphs (no
// `innerHTML`, no markdown), each citation's title and URL as text (no anchor: only "Open in tab", for an
// `http(s)` URL, opens one, through the address bar's path), and the cited domains grouped by registrable
// domain. Citations are numbered in the engine's order; those of the watched domain are marked and tagged,
// and so is its group. Delete asks first.

export interface AiAnswerProps {
  /** The answer (`id: null`: shown, not kept, as the retention is `off`). */
  readonly answer: Omit<AiAnswerRecord, 'id'> & { readonly id: number | null };
  /** The watched registrable domain (`null`: none). */
  readonly watched: string | null;
  readonly onOpenUrl: (url: string) => void;
  /** Deletes it (after the confirm); absent for an answer not kept. */
  readonly onDelete?: (() => void) | undefined;
}

export function AiAnswer({ answer, watched, onOpenUrl, onDelete }: AiAnswerProps) {
  const confirm = useInlineConfirm();
  const rows = citationRows(answer.citations, watched);
  const groups = domainGroups(answer.citations, watched);
  return (
    <article className="ai-answer" data-testid="ai-answer" aria-labelledby="ai-answer-query">
      <div className="ai-answer-main">
        {/* The row above names the question; read here, it is the article's name. */}
        <h3 className="visually-hidden" id="ai-answer-query" data-testid="ai-answer-query">
          <bdi dir="auto">{answer.query}</bdi>
        </h3>
        <div className="ai-answer-text" data-testid="ai-answer-text" dir="auto">
          {answerParagraphs(answer.answer).map((line, index) => (
            <p key={index} dir="auto">
              {line}
            </p>
          ))}
        </div>
        {answer.answerTruncated ? <p className="ai-answers-note">{TEXT.truncated}</p> : null}
        <p className="ai-answers-note" data-testid="ai-answer-meta">
          {engineLabel(answer.engine)} · {viaLabel(answer.via)} · {whenText(answer.createdAt)} · {AI_ANSWER_ORIGIN_LABELS[answer.origin]}
        </p>
        <p className="ai-answers-note">{TEXT.untrustedNote}</p>
        {onDelete ? (
          confirm.confirming ? (
            <span className="ai-answers-confirm" role="group" aria-label={TEXT.deleteConfirm}>
              <span className="ai-answers-note">{TEXT.deleteConfirm}</span>
              <button
                type="button"
                className="panel-button ai-answers-danger"
                data-testid="ai-answer-delete-confirm"
                onClick={() => {
                  confirm.end();
                  onDelete();
                }}
              >
                <span>{TEXT.delete}</span>
              </button>
              <button ref={confirm.keep} type="button" className="panel-button" data-testid="ai-answer-delete-keep" onClick={confirm.end}>
                <span>{TEXT.keep}</span>
              </button>
            </span>
          ) : (
            <button ref={confirm.control} type="button" className="panel-button ai-answers-danger ai-answer-delete" data-testid="ai-answer-delete" onClick={confirm.ask}>
              <span>{TEXT.deleteAnswer}</span>
            </button>
          )
        ) : null}
      </div>

      <div className="ai-answer-sources">
        <h4 className="visually-hidden">{TEXT.citationsTitle}</h4>
        {rows.length === 0 ? (
          <p className="ai-answers-note">{TEXT.noCitations}</p>
        ) : (
          <ol className="ai-answer-citations">
            {rows.map((row, index) => (
              <li key={`${index} ${row.url}`} className="ai-answer-citation" data-testid="ai-answer-citation" data-watched={row.watched ? 'true' : undefined}>
                <span className="ai-answer-mark" aria-hidden="true" data-watched={row.watched ? 'true' : undefined}>
                  {index + 1}
                </span>
                <span className="ai-answer-citation-text">
                  {row.title !== '' || row.watched ? (
                    <span className="ai-answer-citation-title">
                      {row.title !== '' ? <bdi dir="auto">{row.title}</bdi> : null}
                      {row.watched ? <span className="ai-answer-tag">{TEXT.watchedTag}</span> : null}
                    </span>
                  ) : null}
                  <span className="ai-answer-citation-url">{row.url}</span>
                </span>
                {row.openable ? (
                  <button type="button" className="tool" data-testid="ai-answer-open-in-tab" aria-label={`${TEXT.openInTab}: ${row.title === '' ? row.url : row.title}`} title={TEXT.openInTab} onClick={() => onOpenUrl(row.url)}>
                    <OpenTabIcon />
                  </button>
                ) : null}
              </li>
            ))}
          </ol>
        )}
        {groups.length > 0 ? (
          <>
            <h4 className="ai-answer-subtitle">{TEXT.domainsTitle}</h4>
            <ul className="ai-answer-domains">
              {groups.map((group) => (
                <li key={group.domain} className="ai-answer-domain" data-testid="ai-answer-domain" data-watched={group.watched ? 'true' : undefined}>
                  {group.domain} · {group.count}
                  {group.watched ? ` · ${TEXT.watched}` : null}
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </article>
  );
}
