import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { FEEDBACK_LIMITS, FEEDBACK_TYPES, feedbackHandoff, type FeedbackType } from '@app/specs/feedback.spec';
import type { FeedbackInput } from '@app/specs/feedback.schema';
import { feedbackBody, feedbackTitle, screenshotPreview } from '../feedback';
import { ChevronIcon, CopyIcon, GlobeIcon, OpenTabIcon } from '../icons';
import { ipc } from '../ipc';
import { HelpSheetFrame, useHelpSheet, type HelpSheetProps } from './ShortcutsView';
import '../feedback.css';

const MAC = /\bMac/.test(navigator.userAgent);
const TYPES = Object.keys(FEEDBACK_TYPES) as FeedbackType[];

interface Draft {
  type: FeedbackType;
  message: string;
  detail: Record<FeedbackType, string>;
  title?: string;
  image?: string;
  includeInfo: boolean;
}

const empty: Draft = { type: 'general', message: '', detail: { general: '', bug: '', feature: '' }, includeInfo: false };

function hasContent(draft: Draft): boolean {
  return Boolean(draft.message || draft.title || draft.image || draft.includeInfo || Object.values(draft.detail).some(Boolean));
}

// The App slot stays mounted when a sheet closes. Keep only this window's draft in memory
// so the user can reproduce a bug or grab a screenshot and return (feedback.feature.md).
export function FeedbackSheet(props: HelpSheetProps) {
  const { open, request, focusSeq, close } = useHelpSheet('feedback', props, 'report-issue');
  const [draft, setDraft] = useState(empty);
  const [info, setInfo] = useState<string | null>(null);
  const [loadingImage, setLoadingImage] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setReview(false);
      return;
    }
    if (!loadingImage) setDraft((was) => hasContent(was) ? was : { ...empty, type: request === 'report-issue' ? 'bug' : 'general' });
    void ipc.help.feedbackInfo.query().then(setInfo).catch(() => undefined);
  }, [open, request, focusSeq]);

  if (!open) return null;
  const patch = (changes: Partial<Draft>) => setDraft((was) => ({ ...was, ...changes }));
  const addImage = async (file: File) => {
    if (loadingImage) return;
    setLoadingImage(true);
    setImageError(false);
    const image = await screenshotPreview(file).catch(() => null);
    if (image) patch({ image });
    else setImageError(true);
    setLoadingImage(false);
  };
  const { type } = draft;
  const details = draft.includeInfo ? info : null;

  return (
    <HelpSheetFrame testId="feedback-view" title="Send feedback" closeLabel="Close feedback" focusSeq={focusSeq} onClose={close}>
      <div className="feedback">
        {review ? (
          <Review
            title={draft.title ?? feedbackTitle(type, draft.message)}
            onTitle={(title) => patch({ title })}
            body={feedbackBody(type, draft.message, draft.detail[type], details)}
            image={draft.image}
            busy={busy}
            setBusy={setBusy}
            edit={() => setReview(false)}
          />
        ) : (
          <Composer
            draft={draft}
            patch={patch}
            info={info}
            loadingImage={loadingImage}
            imageError={imageError}
            addImage={addImage}
            removeImage={() => { patch({ image: undefined }); setImageError(false); }}
            discard={() => { setDraft(empty); setImageError(false); }}
            review={() => setReview(true)}
          />
        )}
      </div>
    </HelpSheetFrame>
  );
}

function Composer({ draft, patch, info, loadingImage, imageError, addImage, removeImage, discard, review }: {
  draft: Draft;
  patch: (changes: Partial<Draft>) => void;
  info: string | null;
  loadingImage: boolean;
  imageError: boolean;
  addImage: (file: File) => Promise<void>;
  removeImage: () => void;
  discard: () => void;
  review: () => void;
}) {
  const message = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const chooser = useRef<HTMLButtonElement>(null);
  // Whether discarding is being confirmed; `null` until it is asked. The button that takes the other's
  // place takes its focus, so Esc still reaches the sheet.
  const [confirm, setConfirm] = useState<boolean | null>(null);
  // An empty draft has nothing to discard. Kept, the answer would focus its button as writing starts again.
  if (confirm !== null && !hasContent(draft)) setConfirm(null);
  const { type, detail, image } = draft;
  const prompt = FEEDBACK_TYPES[type];
  // The type whose empty detail field is open: one with text is always shown.
  const [opened, setOpened] = useState<FeedbackType | null>(null);
  const written = draft.message.trim() !== '';
  const ready = written && !loadingImage;
  // While an image is read, buttons stay focusable (`aria-disabled`; their clicks do nothing): a focused
  // button that turned `disabled` would drop focus out of the sheet, and Esc with it.
  const reading = loadingImage || undefined;
  useEffect(() => { message.current?.focus(); }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || !(MAC ? event.metaKey : event.ctrlKey) || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (ready && !event.repeat) review();
  };

  return (
    <div className="feedback-compose" onPaste={(event) => {
      const file = event.clipboardData.files[0];
      if (!file) return;
      event.preventDefault();
      void addImage(file);
    }}>
      <p className="feedback-public" id="feedback-public">
        <GlobeIcon />
        <span><strong>This becomes a public issue on GitHub.</strong> You review the draft first, and nothing is posted from frost.</span>
      </p>
      <div className="feedback-types" role="radiogroup" aria-label="Feedback type">
        {TYPES.map((choice) => (
          <label key={choice} className="feedback-type">
            <input type="radio" name="feedback-type" value={choice} checked={type === choice} onChange={() => { setOpened(null); patch({ type: choice }); }} />
            <span>{FEEDBACK_TYPES[choice].label}</span>
            <small>{FEEDBACK_TYPES[choice].when}</small>
          </label>
        ))}
      </div>
      <div className="feedback-question">
        <label htmlFor="feedback-message">{prompt.question}</label>
        <span className="feedback-count">{draft.message.length} / {FEEDBACK_LIMITS.message}</span>
      </div>
      <textarea
        id="feedback-message" ref={message} data-help-focus="" aria-describedby="feedback-public" rows={5} placeholder={prompt.hint}
        value={draft.message} maxLength={FEEDBACK_LIMITS.message}
        onChange={(event) => patch({ message: event.target.value })}
        onKeyDown={onKeyDown}
      />
      <h2 className="feedback-optional" id="feedback-optional">Add to it (optional)</h2>
      <ul className="row-card feedback-additions" aria-labelledby="feedback-optional">
        <li className="row-card-row">
          <span className="row-card-text">
            <span className="row-card-label">Screenshot</span>
            <span className="row-card-help">Choose a file or paste an image</span>
          </span>
          <input type="file" hidden ref={picker} accept="image/png,image/jpeg,image/webp" onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void addImage(file);
          }} />
          {image && <button className="panel-button" type="button" aria-disabled={reading} onClick={() => {
            if (reading) return;
            chooser.current?.focus();
            removeImage();
          }}>Remove</button>}
          <button className="panel-button" type="button" ref={chooser} aria-disabled={reading} onClick={() => { if (!reading) picker.current?.click(); }}>
            {loadingImage ? 'Reading image…' : image ? 'Replace screenshot' : 'Add screenshot'}
          </button>
          {image && <div className="feedback-preview"><img className="feedback-image" src={image} alt="Screenshot preview" /></div>}
          {imageError && <p role="alert">Couldn’t read that image. Try a smaller PNG, JPEG or WebP up to 8 MB.</p>}
        </li>
        <li className="row-card-row">
          <span className="row-card-text">
            <span className="row-card-label">{prompt.detail}</span>
            <span className="row-card-help" id="feedback-detail-hint">{prompt.detailHint}</span>
          </span>
          {opened === type || detail[type] ? (
            <textarea
              id="feedback-detail" aria-label={prompt.detail} aria-describedby="feedback-detail-hint" rows={3}
              // Opened by its button, which is gone then: focus goes on to the field.
              autoFocus={opened === type}
              value={detail[type]} maxLength={FEEDBACK_LIMITS.detail} onKeyDown={onKeyDown}
              onChange={(event) => { setOpened(type); patch({ detail: { ...detail, [type]: event.target.value } }); }}
            />
          ) : <button className="panel-button" type="button" onClick={() => setOpened(type)}>{prompt.addDetail}</button>}
        </li>
        {info && (
          <li className="row-card-row">
            <span className="row-card-text">
              <span className="row-card-label">App details</span>
              <span className="row-card-help" id="feedback-info">{info}</span>
            </span>
            <button className="settings-switch" type="button" role="switch" aria-checked={draft.includeInfo} aria-label="Include app details" aria-describedby="feedback-info" onClick={() => patch({ includeInfo: !draft.includeInfo })}>
              <span className="settings-switch-knob" aria-hidden="true" />
            </button>
          </li>
        )}
      </ul>
      <div className="feedback-footer">
        {hasContent(draft) && (
          <div className="feedback-discard">
            {confirm ? (
              <>
                Discard this draft?
                <button className="feedback-action" type="button" autoFocus onClick={() => setConfirm(false)}>Keep editing</button>
                <button className="feedback-action" type="button" aria-disabled={reading} onClick={() => {
                  if (reading) return;
                  setConfirm(null);
                  setOpened(null);
                  discard();
                  message.current?.focus();
                }}>Discard</button>
              </>
            ) : <button className="feedback-action" type="button" autoFocus={confirm === false} onClick={() => setConfirm(true)}>Discard draft</button>}
          </div>
        )}
        {!ready && <span className="feedback-waiting">{loadingImage ? 'Reading image…' : 'Write a message to review it'}</span>}
        <button className="panel-button panel-button-primary" type="button" disabled={!written} aria-disabled={reading} onClick={() => { if (ready) review(); }}>
          Review draft <kbd aria-hidden="true">{MAC ? '⌘' : 'Ctrl'} ↵</kbd>
        </button>
      </div>
    </div>
  );
}

function Review({ title, onTitle, body, image, busy, setBusy, edit }: {
  title: string;
  onTitle: (title: string) => void;
  body: string;
  image?: string;
  busy: boolean;
  setBusy: (pending: boolean) => void;
  edit: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState('');
  const { copyBody } = feedbackHandoff(title.trim(), body);
  useEffect(() => { input.current?.focus(); }, []);
  async function run(request: FeedbackInput) {
    if (busy) return;
    setBusy(true);
    setNote('');
    const outcome = await ipc.help.feedback.mutate(request).catch(() => 'failed' as const);
    setBusy(false);
    switch (outcome) {
      case 'opened':
        setNote('Nothing has been posted yet. ' + (copyBody ? 'Paste the copied body on GitHub.' : image ? 'Paste the copied screenshot on GitHub.' : 'Review and post the issue on GitHub.'));
        break;
      case 'copied': setNote(request.action === 'copy-image' ? 'Screenshot copied.' : 'Issue body copied.'); break;
      case 'needs-gesture': setNote('Click the button again to continue.'); break;
      case 'copy-failed': setNote('Couldn’t copy to the clipboard. Check your screenshot or try again.'); break;
      case 'open-failed': setNote('Couldn’t open GitHub. Try again or copy the issue body.'); break;
      case 'failed': setNote('Couldn’t complete that action. Your draft is still here.'); break;
    }
  }
  return (
    <div className="feedback-review">
      <h2>Review GitHub draft</h2>
      <p>SnowOpsHQ/frost · Public issue</p>
      <label htmlFor="feedback-title">Issue title</label>
      <input
        type="text" id="feedback-title" ref={input} data-help-focus="" maxLength={FEEDBACK_LIMITS.title}
        value={title} readOnly={busy} onChange={(event) => { onTitle(event.target.value); setNote(''); }}
      />
      <div className="feedback-tools">
        Issue body
        <button className="feedback-action" type="button" aria-label="Copy issue body" aria-disabled={busy} onClick={() => void run({ action: 'copy-body', body })}>
          <CopyIcon />Copy
        </button>
      </div>
      <pre data-testid="feedback-body" tabIndex={0} aria-label="Issue body">{body}</pre>
      {image && (
        <>
          <img className="feedback-image" src={image} alt="Screenshot preview" />
          <button className="feedback-action" type="button" aria-disabled={busy} onClick={() => void run({ action: 'copy-image', image })}>
            <CopyIcon />Copy screenshot
          </button>
        </>
      )}
      <p>{copyBody ? 'This draft is too long for a link. Frost will copy the body for you to paste on GitHub. The title may stay in your browser history.' : 'The draft will be in the GitHub URL and may stay in your browser history.'} Remove private details before continuing.</p>
      {image && <p>{copyBody ? 'After pasting the body, return here to copy the screenshot.' : 'Frost will copy the screenshot for you to paste on GitHub.'}</p>}
      <div className="feedback-footer">
        <button className="feedback-action" type="button" disabled={busy} onClick={edit}><ChevronIcon />Edit feedback</button>
        <button className="panel-button panel-button-primary" type="button" disabled={!title.trim()} aria-disabled={busy} onClick={() => void run({
          action: 'open', title, body, ...(image && !copyBody ? { image } : {}),
        })}>
          Open in GitHub <OpenTabIcon />
        </button>
      </div>
      <p role="status">{busy ? 'Working…' : note}</p>
    </div>
  );
}
