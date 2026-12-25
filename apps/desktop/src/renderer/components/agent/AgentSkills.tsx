import { useLayoutEffect, useRef, useState } from 'react';
import {
  filterSkills,
  SKILL_DUPLICATE_LABEL,
  SKILL_EDITOR_FIELDS,
  SKILL_EXPORT_MESSAGES,
  SKILL_FILE_WORDS,
  SKILL_IMPORT_CONFLICT_MESSAGES,
  SKILL_IMPORT_MESSAGES,
  SKILL_LIBRARY_WORDS,
  type AgentSaveSkillResult,
  type AgentSkillImportPreview,
  type AgentSkillSaveMode,
  type SkillEditorField,
} from '@app/specs/agent-data.spec';
import { AGENT_POLISH_TEST_IDS, AGENT_SKILLS_WORDS } from '@app/specs/agent-panel.spec';
import type { AgentSkillView } from '@app/specs/agent-session.spec';
import { AGENT_TOOLS } from '@app/specs/agent-tools.spec';
import { SKILL_INPUT_SLOTS, SKILL_LIMITS, SKILL_WARNINGS } from '@app/specs/skills.spec';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { agentActions } from '../../agent-actions';
import {
  draftFromDetail,
  draftSlots,
  draftToSkill,
  emptySkillDraft,
  fieldErrors,
  saveSkillMessage,
  setInputField,
  skillDraftWarnings,
  skillJobGroups,
  slotHelp,
  toggleInput,
  toggleTool,
  toolChoices,
  type SkillEditorDraft,
  type SkillListItem,
} from '../../agent-view';
import { MoreIcon } from './agent-icons';

// The skills editor (`agent-data.feature.md`, Skills editor): every skill main lists, built-ins
// marked read-only with "Duplicate to edit", the user's own labelled "Your skill" with Edit,
// Duplicate and Delete; and a form for a skill (name, description, the catalogue's tools with their
// risk, the instructions with the allowed `{{slot}}` list, the inputs it asks for). Main validates
// every save with the skill schema and answers inline errors, shown beside their fields. A search box
// filters the list (Phase 8 Task 5, `filterSkills`: name, description or id) and each skill has a
// switch: a skill switched off stays listed but is left out of the composer's picker and the palette.
//
// Skills files (Phase 8 Task 6; `agent-data.feature.md`, Import and export): Export (one of the
// user's skills) and Export all ask main, which asks where in its own save dialog. Import… asks main,
// which asks which file in its own open dialog and answers a review: the sheet lists each entry's
// tools, the acting-tools warning, any conflict, and its instructions as plain text (never markup).
// An imported skill's instructions become the user's own turn when it runs, so Import stays disabled
// until every selected entry's instructions have been opened on screen.
//
// docs/plans/surface-polish.md, PR 11: the list is grouped by the job a skill does (`skillJobGroups`), a row its
// name, one line of description and its switch; the name opens the whole description, whose it is, its
// instructions and its actions. Search and New skill share the first row, Import and Export all their menu.

interface Editing {
  readonly mode: AgentSkillSaveMode;
  readonly draft: SkillEditorDraft;
}

function FieldError({ field, message, conflict }: { readonly field: SkillEditorField; readonly message: string | undefined; readonly conflict?: boolean }) {
  if (message === undefined) return null;
  return (
    <p className="agent-field-error" role="alert" id={`agent-skill-error-${field}`} data-testid={conflict ? 'agent-skill-message' : `agent-skill-error-${field}`}>
      {message}
    </p>
  );
}

function SkillEditor({ editing, onDone, builtinNames }: { readonly editing: Editing; readonly onDone: (message: string | null) => void; readonly builtinNames: readonly string[] }) {
  const [draft, setDraft] = useState(editing.draft);
  const warnings = skillDraftWarnings(draft, builtinNames);
  const form = useRef<HTMLFormElement>(null);
  const [feedback, setFeedback] = useState<{ submitted: SkillEditorDraft; answer: AgentSaveSkillResult } | null>(null);
  const [busy, setBusy] = useState(false);
  const result = feedback?.answer ?? null;
  const errors = fieldErrors(result);
  const idConflict = editing.mode === 'create' && (result?.result === 'exists' || result?.result === 'builtin-id');
  if (idConflict) errors.id = saveSkillMessage(result)!;
  // The answer describes the submitted draft. Keep errors only on fields still as submitted.
  if (feedback) {
    for (const field of SKILL_EDITOR_FIELDS) {
      if (draft[field] !== feedback.submitted[field]) delete errors[field];
    }
    if (draft.instructions !== feedback.submitted.instructions) delete errors.inputs;
  }
  const validation = (field: SkillEditorField) => (errors[field] === undefined ? {} : { 'aria-invalid': true, 'aria-describedby': `agent-skill-error-${field}` });
  const slots = draftSlots(draft);

  useLayoutEffect(() => {
    const editor = form.current;
    if (!feedback || !editor || (document.activeElement !== document.body && !editor.contains(document.activeElement))) return;
    const first = editor.querySelector<HTMLElement>('[aria-invalid="true"]');
    const control = first instanceof HTMLFieldSetElement ? first.querySelector('input') : first;
    control?.focus({ preventScroll: true });
    control?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
  }, [feedback]);

  const save = () => {
    if (busy) return;
    setBusy(true);
    void agentActions.saveSkill(draftToSkill(draft), editing.mode).then((answer) => {
      setBusy(false);
      if (answer.result === 'saved') onDone(saveSkillMessage(answer));
      else setFeedback({ submitted: draft, answer });
    });
  };

  return (
    <form
      ref={form}
      className="agent-section agent-skill-editor"
      data-testid="agent-skill-editor"
      data-mode={editing.mode}
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <h3 className="agent-section-title">{editing.mode === 'create' ? 'New skill' : 'Edit skill'}</h3>
      <label className="agent-field-label" htmlFor="agent-skill-id">
        Id (lower-case words joined by hyphens)
      </label>
      <input
        id="agent-skill-id"
        {...validation('id')}
        className="agent-text-field"
        data-testid="agent-skill-field-id"
        value={draft.id}
        readOnly={editing.mode === 'update'}
        maxLength={SKILL_LIMITS.maxIdChars * 2}
        spellCheck={false}
        onChange={(event) => setDraft({ ...draft, id: event.target.value })}
      />
      <FieldError field="id" message={errors.id} conflict={idConflict} />
      <label className="agent-field-label" htmlFor="agent-skill-name">
        Name
      </label>
      <input id="agent-skill-name" {...validation('name')} className="agent-text-field" data-testid="agent-skill-field-name" value={draft.name} maxLength={SKILL_LIMITS.maxNameChars * 2} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
      <FieldError field="name" message={errors.name} />
      <label className="agent-field-label" htmlFor="agent-skill-description">
        Description
      </label>
      <input
        id="agent-skill-description"
        {...validation('description')}
        className="agent-text-field"
        data-testid="agent-skill-field-description"
        value={draft.description}
        maxLength={SKILL_LIMITS.maxDescriptionChars * 2}
        onChange={(event) => setDraft({ ...draft, description: event.target.value })}
      />
      <FieldError field="description" message={errors.description} />

      <fieldset className="agent-fieldset" data-testid="agent-skill-tools" {...validation('allowedTools')}>
        <legend className="agent-field-label">Tools it may use</legend>
        <FieldError field="allowedTools" message={errors.allowedTools} />
        {toolChoices().map((tool) => (
          <label key={tool.name} className="agent-toggle" data-risk={tool.risk}>
            <input type="checkbox" data-testid={`agent-skill-tool-${tool.name}`} checked={draft.allowedTools.includes(tool.name)} onChange={(event) => setDraft(toggleTool(draft, tool.name, event.target.checked))} />
            <span>
              {tool.label}
              <span className="agent-chip agent-risk" data-risk={tool.risk}>
                {tool.riskLabel}
              </span>
            </span>
          </label>
        ))}
      </fieldset>

      <label className="agent-field-label" htmlFor="agent-skill-instructions">
        Instructions
      </label>
      <textarea
        id="agent-skill-instructions"
        {...validation('instructions')}
        className="agent-input agent-skill-instructions"
        data-testid="agent-skill-field-instructions"
        value={draft.instructions}
        rows={8}
        maxLength={SKILL_LIMITS.maxInstructionChars * 2}
        onChange={(event) => setDraft({ ...draft, instructions: event.target.value })}
      />
      <FieldError field="instructions" message={errors.instructions} />
      <ul className="agent-slot-list" data-testid="agent-skill-slots" aria-label="Placeholders you can use">
        {slotHelp().map((slot) => (
          <li key={slot.slot} data-used={slots?.includes(slot.slot) === true}>
            <code className="agent-slot">{slot.placeholder}</code> {slot.help}
          </li>
        ))}
      </ul>

      <fieldset className="agent-fieldset" data-testid="agent-skill-inputs" {...validation('inputs')}>
        <legend className="agent-field-label">Ask the user for</legend>
        <FieldError field="inputs" message={errors.inputs} />
        {SKILL_INPUT_SLOTS.map((slot) => {
          const input = draft.inputs.find((item) => item.slot === slot);
          return (
            <div key={slot} className="agent-skill-input-row">
              <label className="agent-toggle">
                <input type="checkbox" data-testid={`agent-skill-ask-${slot}`} checked={input !== undefined} onChange={(event) => setDraft(toggleInput(draft, slot, event.target.checked))} />
                <span>
                  <code className="agent-slot">{`{{${slot}}}`}</code>
                </span>
              </label>
              {input !== undefined ? (
                <div className="agent-skill-input-fields">
                  <label className="agent-field-label">
                    Label
                    <input
                      className="agent-text-field"
                      aria-label={`Label for ${slot}`}
                      data-testid={`agent-skill-input-label-${slot}`}
                      value={input.label}
                      maxLength={SKILL_LIMITS.maxInputLabelChars * 2}
                      onChange={(event) => setDraft(setInputField(draft, slot, 'label', event.target.value))}
                    />
                  </label>
                  <label className="agent-field-label">
                    Hint (optional)
                    <input
                      className="agent-text-field"
                      aria-label={`Hint (optional) for ${slot}`}
                      data-testid={`agent-skill-input-placeholder-${slot}`}
                      value={input.placeholder}
                      maxLength={SKILL_LIMITS.maxInputPlaceholderChars * 2}
                      onChange={(event) => setDraft(setInputField(draft, slot, 'placeholder', event.target.value))}
                    />
                  </label>
                </div>
              ) : null}
            </div>
          );
        })}
      </fieldset>

      {warnings.map((warning) => (
        <p key={warning} className="agent-field-warning" role="note" data-testid="agent-skill-warning">
          {warning}
        </p>
      ))}
      {result !== null && !idConflict && (result.result !== 'invalid' || Object.keys(errors).length > 0) ? (
        <p className="agent-key-message" role="status" data-testid="agent-skill-message">
          {saveSkillMessage(result)}
        </p>
      ) : null}
      <div className="agent-key-row">
        <button type="submit" className="agent-button agent-button-primary" data-testid="agent-skill-save" disabled={busy}>
          Save
        </button>
        <button type="button" className="agent-button" data-testid="agent-skill-cancel" onClick={() => onDone(null)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function SkillImportReview({ preview, onDone }: { readonly preview: AgentSkillImportPreview; readonly onDone: (message: string) => void }) {
  const [selected, setSelected] = useState<ReadonlySet<number>>(() => new Set(preview.items.filter((item) => item.valid).map((item) => item.index)));
  const [opened, setOpened] = useState<ReadonlySet<number>>(() => new Set());
  const [shown, setShown] = useState<ReadonlySet<number>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const toggled = (set: ReadonlySet<number>, index: number, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(index);
    else next.delete(index);
    return next;
  };
  const chosen = preview.items.filter((item) => item.valid && selected.has(item.index)).map((item) => item.index);
  const unread = chosen.some((index) => !opened.has(index));
  const overRoom = chosen.length > preview.room;
  const hint = unread ? SKILL_FILE_WORDS.openEveryFirst : overRoom ? SKILL_FILE_WORDS.overRoom : null;
  const confirm = () => {
    if (busy || chosen.length === 0 || unread || overRoom) return;
    setBusy(true);
    void agentActions.importSkills(preview.token, chosen).then((answer) => {
      setBusy(false);
      onDone(SKILL_IMPORT_MESSAGES[answer.result] ?? SKILL_IMPORT_MESSAGES.failed);
    });
  };
  const cancel = () => {
    void agentActions.cancelSkillImport(preview.token);
    onDone(SKILL_IMPORT_MESSAGES.cancelled);
  };

  return (
    <section className="agent-section agent-skill-import" data-testid="agent-skill-import">
      <h3 className="agent-section-title">{SKILL_FILE_WORDS.reviewTitle}</h3>
      <p className="agent-section-text" role="note" data-testid="agent-skill-import-explainer">
        {SKILL_FILE_WORDS.reviewExplainer}
      </p>
      <ul className="agent-list">
        {preview.items.map((item) => (
          <li key={item.index} className="agent-list-item agent-skill-item" data-testid="agent-skill-import-item" data-index={item.index} data-valid={item.valid}>
            <label className="agent-toggle">
              <input
                type="checkbox"
                data-testid="agent-skill-import-select"
                aria-label={item.name ?? item.id ?? `Entry ${item.index + 1}`}
                checked={item.valid && selected.has(item.index)}
                disabled={!item.valid || busy}
                onChange={(event) => setSelected(toggled(selected, item.index, event.target.checked))}
              />
              <span className="agent-list-text">
                <span className="agent-list-title">{item.name ?? item.id ?? `Entry ${item.index + 1}`}</span>
                {item.id !== null ? <code className="agent-slot">{item.id}</code> : null}
                {item.valid ? <span className="agent-list-sub">{item.description}</span> : null}
              </span>
            </label>
            {item.valid ? (
              <div className="agent-list-text">
                {SKILL_IMPORT_CONFLICT_MESSAGES[item.conflict] !== null ? (
                  <p className="agent-field-warning" role="note" data-testid="agent-skill-import-conflict">
                    {SKILL_IMPORT_CONFLICT_MESSAGES[item.conflict]}
                  </p>
                ) : null}
                <span className="agent-field-label">{SKILL_FILE_WORDS.toolsLabel}</span>
                <ul className="agent-slot-list" aria-label={SKILL_FILE_WORDS.toolsLabel}>
                  {item.tools.map((tool) => (
                    <li key={tool} data-testid="agent-skill-import-tool">
                      {AGENT_TOOLS[tool]?.label ?? tool}
                    </li>
                  ))}
                </ul>
                {item.actingTools ? (
                  <p className="agent-field-warning" role="note" data-testid="agent-skill-import-acting">
                    {SKILL_WARNINGS.actingTools}
                  </p>
                ) : null}
                {item.inputs.length > 0 ? (
                  <p className="agent-list-sub" data-testid="agent-skill-import-inputs">
                    {SKILL_FILE_WORDS.inputsLabel}: {item.inputs.map((input) => input.label).join(', ')}
                  </p>
                ) : null}
                <button
                  type="button"
                  className="agent-button"
                  data-testid="agent-skill-import-show"
                  aria-expanded={shown.has(item.index)}
                  onClick={() => {
                    setShown(toggled(shown, item.index, !shown.has(item.index)));
                    setOpened(toggled(opened, item.index, true));
                  }}
                >
                  {shown.has(item.index) ? SKILL_FILE_WORDS.hideInstructions : SKILL_FILE_WORDS.showInstructions}
                </button>
                {shown.has(item.index) ? (
                  <pre className="agent-skill-import-instructions" data-testid="agent-skill-import-instructions" tabIndex={0}>
                    {item.instructions}
                  </pre>
                ) : null}
              </div>
            ) : (
              <p className="agent-field-error" role="note">
                {SKILL_FILE_WORDS.invalidLabel}: <span data-testid="agent-skill-import-error">{item.error}</span>
              </p>
            )}
          </li>
        ))}
      </ul>
      {hint !== null && chosen.length > 0 ? (
        <p className="agent-section-text agent-muted" role="status" data-testid="agent-skill-import-hint">
          {hint}
        </p>
      ) : null}
      <div className="agent-key-row">
        <button type="button" className="agent-button agent-button-primary" data-testid="agent-skill-import-confirm" disabled={busy || chosen.length === 0 || unread || overRoom} onClick={confirm}>
          {SKILL_FILE_WORDS.confirm}
        </button>
        <button type="button" className="agent-button" data-testid="agent-skill-import-cancel" disabled={busy} onClick={cancel}>
          {SKILL_FILE_WORDS.cancel}
        </button>
      </div>
    </section>
  );
}

interface SkillActions {
  readonly busy: boolean;
  readonly toggle: (id: string, enabled: boolean) => void;
  readonly edit: (id: string) => void;
  readonly duplicate: (id: string) => void;
  readonly exportOne: (id: string) => void;
  readonly remove: (id: string) => void;
}

/** One skill's row: name, one line and a switch; the name opens the rest. */
function SkillRow({ item, actions }: { readonly item: SkillListItem; readonly actions: SkillActions }) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  /** The skill's instructions, read from main when they are first asked for (`null`: not yet, or gone). */
  const [text, setText] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const { busy } = actions;
  const toggleOpen = () => {
    setOpen(!open);
    setConfirming(false);
    if (open) return;
    setGone(false);
    void agentActions.skillDetail(item.id).then((detail) => {
      setText(detail?.instructions ?? null);
      setGone(detail === null);
    });
  };
  const more = `agent-skill-more-${item.id}`;
  return (
    <li className="agent-skill" data-testid="agent-skill-item" data-skill-id={item.id} data-builtin={item.builtin} data-open={open}>
      <div className="agent-row">
        <button type="button" className="agent-skill-name" data-testid={AGENT_POLISH_TEST_IDS.skillOpen} aria-expanded={open} aria-controls={open ? more : undefined} onClick={toggleOpen}>
          <span className="agent-row-label" data-testid="agent-skill-name">
            {item.name}
          </span>
          {open ? null : <span className="agent-row-help">{item.description}</span>}
        </button>
        <label className="agent-skill-toggle">
          <input type="checkbox" role="switch" className="agent-switch" data-testid="agent-skill-switch" aria-label={item.name} checked={item.enabled} disabled={busy} onChange={(event) => actions.toggle(item.id, event.target.checked)} />
          <span className="tw:sr-only">{item.enabled ? SKILL_LIBRARY_WORDS.on : SKILL_LIBRARY_WORDS.off}</span>
        </label>
      </div>
      {open ? (
        <div id={more} className="agent-skill-more">
          <p className="agent-section-text">{item.description}</p>
          <span className="agent-chip" data-testid="agent-skill-badge" data-tone={item.builtin ? 'pending' : 'ok'}>
            {item.badge}
          </span>
          <p className="agent-field-label">{AGENT_SKILLS_WORDS.fullText}</p>
          {text === null ? (
            <p className="agent-section-text agent-muted" role="status">
              {gone ? AGENT_SKILLS_WORDS.unavailable : AGENT_SKILLS_WORDS.loading}
            </p>
          ) : (
            <pre className="agent-skill-import-instructions" data-testid={AGENT_POLISH_TEST_IDS.skillText} tabIndex={0}>
              {text}
            </pre>
          )}
          <div className="agent-list-actions">
            {item.builtin ? (
              <button type="button" className="agent-button" data-testid="agent-skill-duplicate" disabled={busy} onClick={() => actions.duplicate(item.id)}>
                {SKILL_DUPLICATE_LABEL}
              </button>
            ) : confirming ? (
              <>
                <button type="button" className="agent-button agent-button-primary" data-testid="agent-skill-delete-yes" disabled={busy} onClick={() => actions.remove(item.id)}>
                  Delete
                </button>
                <button type="button" className="agent-button" data-testid="agent-skill-delete-no" autoFocus onClick={() => setConfirming(false)}>
                  Keep
                </button>
              </>
            ) : (
              <>
                <button type="button" className="agent-button" data-testid="agent-skill-edit" disabled={busy} onClick={() => actions.edit(item.id)}>
                  Edit
                </button>
                <button type="button" className="agent-button" data-testid="agent-skill-duplicate" disabled={busy} onClick={() => actions.duplicate(item.id)}>
                  Duplicate
                </button>
                <button type="button" className="agent-button" data-testid="agent-skill-export" disabled={busy} onClick={() => actions.exportOne(item.id)}>
                  {SKILL_FILE_WORDS.export}
                </button>
                <button type="button" className="agent-button" data-testid="agent-skill-delete" disabled={busy} onClick={() => setConfirming(true)}>
                  Delete
                </button>
              </>
            )}
          </div>
        </div>
      ) : null}
    </li>
  );
}

export function AgentSkills({ skills }: { readonly skills: readonly AgentSkillView[] }) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [review, setReview] = useState<AgentSkillImportPreview | null>(null);

  const open = (id: string) => {
    setBusy(true);
    void agentActions.skillDetail(id).then((detail) => {
      setBusy(false);
      if (detail === null || detail.builtin) setMessage('That skill is no longer available.');
      else setEditing({ mode: 'update', draft: draftFromDetail(detail) });
    });
  };
  const duplicate = (id: string) => {
    setBusy(true);
    setMessage(null);
    void agentActions.duplicateSkill(id).then((answer) => {
      setBusy(false);
      if (answer.result === 'saved') open(answer.id);
      else setMessage(saveSkillMessage(answer));
    });
  };
  const toggle = (id: string, enabled: boolean) => {
    setMessage(null);
    void agentActions.setSkillEnabled(id, enabled).then((ok) => {
      if (!ok) setMessage('That switch could not be saved. Try again.');
    });
  };
  const exportSkills = (ids: readonly string[] | 'all-mine') => {
    setBusy(true);
    setMessage(null);
    void agentActions.exportSkills(ids).then((answer) => {
      setBusy(false);
      setMessage(SKILL_EXPORT_MESSAGES[answer] ?? SKILL_EXPORT_MESSAGES.failed);
    });
  };
  const startImport = () => {
    setBusy(true);
    setMessage(null);
    void agentActions.previewSkillImport().then((answer) => {
      setBusy(false);
      if (answer.result === 'ready') setReview(answer.preview);
      else setMessage(SKILL_IMPORT_MESSAGES[answer.result] ?? SKILL_IMPORT_MESSAGES.failed);
    });
  };
  const remove = (id: string) => {
    setBusy(true);
    void agentActions.deleteSkill(id).then((ok) => {
      setBusy(false);
      setMessage(ok ? 'Skill deleted.' : 'That skill could not be deleted. Try again.');
    });
  };

  if (editing !== null) {
    return (
      <div className="agent-settings" data-testid="agent-skills">
        <SkillEditor
          key={`${editing.mode}:${editing.draft.id}`}
          editing={editing}
          builtinNames={skills.filter((skill) => skill.builtin).map((skill) => skill.name)}
          onDone={(next) => {
            setEditing(null);
            setMessage(next);
          }}
        />
      </div>
    );
  }

  if (review !== null) {
    return (
      <div className="agent-settings" data-testid="agent-skills">
        <SkillImportReview
          key={review.token}
          preview={review}
          onDone={(next) => {
            setReview(null);
            setMessage(next);
          }}
        />
      </div>
    );
  }

  const shown = filterSkills(skills, query);
  const hasOwn = skills.some((skill) => !skill.builtin);

  const actions: SkillActions = { busy, toggle, edit: open, duplicate, exportOne: (id) => exportSkills([id]), remove };

  return (
    <div className="agent-settings" data-testid="agent-skills">
      <div className="agent-skills-tools">
        <input
          type="search"
          className="agent-text-field"
          data-testid="agent-skills-search"
          aria-label={SKILL_LIBRARY_WORDS.searchPlaceholder}
          placeholder={SKILL_LIBRARY_WORDS.searchPlaceholder}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <button
          type="button"
          className="agent-button agent-button-primary"
          data-testid="agent-skill-new"
          onClick={() => {
            setMessage(null);
            setEditing({ mode: 'create', draft: emptySkillDraft() });
          }}
        >
          New skill
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger icon className="tw:shrink-0" data-testid={AGENT_POLISH_TEST_IDS.skillsMore} aria-label={AGENT_SKILLS_WORDS.more} title={AGENT_SKILLS_WORDS.more}>
            <MoreIcon className="agent-more-icon" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="tw:w-44" side="bottom" align="end" aria-label={AGENT_SKILLS_WORDS.more}>
            <DropdownMenuItem data-testid="agent-skills-import" disabled={busy} onClick={startImport}>
              {SKILL_FILE_WORDS.import}
            </DropdownMenuItem>
            <DropdownMenuItem data-testid="agent-skills-export-all" disabled={busy || !hasOwn} onClick={() => exportSkills('all-mine')}>
              {SKILL_FILE_WORDS.exportAll}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <p className="agent-section-text agent-muted">A skill is a saved set of instructions and the tools it may use. Built-in skills are read-only: duplicate one to make it your own.</p>
      {message !== null ? (
        <p className="agent-key-message" role="status" data-testid="agent-skills-message">
          {message}
        </p>
      ) : null}
      {shown.length === 0 && query.trim() !== '' ? (
        <p className="agent-section-text agent-muted" role="status" data-testid="agent-skills-no-match">
          {SKILL_LIBRARY_WORDS.noMatch}
        </p>
      ) : null}
      <div className="agent-settings" data-testid="agent-skill-list">
        {skillJobGroups(shown).map((group) => (
          <section key={group.label} className="agent-group" aria-label={group.label} data-testid={AGENT_POLISH_TEST_IDS.skillGroup}>
            <div className="agent-group-head">
              <h3 className="agent-caps">{group.label}</h3>
              <span className="agent-row-value">{group.on} on</span>
            </div>
            <ul className="agent-card agent-rows">
              {group.items.map((item) => (
                <SkillRow key={item.id} item={item} actions={actions} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
