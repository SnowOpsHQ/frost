import { useEffect, useRef, useState, type RefObject } from 'react';
import type { AgentActiveChatView, AgentAttachableTab, AgentAttachmentView, AgentSetupView, AgentSkillView } from '@app/specs/agent-session.spec';
import { AGENT_APPROVAL_WORDS, AGENT_ATTACH_MESSAGES, AGENT_ATTACH_WORDS, AGENT_ATTACHMENT_STATE_LABELS, AGENT_CHAT_TEST_IDS, AGENT_POLISH_TEST_IDS, AGENT_TOOLBAR_WORDS } from '@app/specs/agent-panel.spec';
import { MAX_CHAT_ATTACHMENTS } from '@app/specs/agent-tools.spec';
import { SKILL_LIBRARY_WORDS } from '@app/specs/agent-data.spec';
import { CHAT_TEXT_MAX_CHARS } from '@app/specs/agent-session.spec';
import { SKILL_SLOT_MAX_CHARS, skillChatNote } from '@app/specs/skills.spec';
import type { PageRef } from '@app/specs/page-ref.spec';
import { agentActions } from '../../agent-actions';
import { focusIsNowhere } from '../../hooks/useHeldFocus';
import {
  atMenuTrigger,
  attachmentName,
  canSend,
  composerKey,
  enabledSkills,
  modelLabel,
  modelLogo,
  modelOptionGroups,
  modelShortLabel,
  pickedSkill,
  pickerSkills,
  reasoningChoice,
  reasoningSelect,
  skillDisplayName,
  skillOptionGroups,
  skillRequest,
  withoutAtTrigger,
  type SkillFieldValues,
} from '../../agent-view';
import { Attachment, AttachmentInfo, AttachmentRemove, Attachments } from '../ai-elements/attachments';
import { PromptInput, PromptInputButton, PromptInputFooter, PromptInputHeader, PromptInputSubmit, PromptInputTextarea, PromptInputTools } from '../ai-elements/prompt-input';
import { Button } from '../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { AgentContextMeter } from './AgentContextMeter';
import { AgentLogo } from './AgentLogo';
import { SendIcon, StopSquareIcon } from './agent-icons';
import { SkillTarget, type SkillTab } from './SkillTarget';

// The message box (`agent-panel.feature.md`, Composer and Message box; plan docs/plans/agent-ai-elements.md,
// Decision 9): one bordered box (the vendored `PromptInput`) holding the attached tabs' chips, the skill's form
// while a skill is picked, the message field, then a toolbar: Attach, the Skill menu, the Model and Effort menus,
// and Send (Run for a skill; Stop while a turn runs), all on one row. Model and Effort say their short names
// ("Sonnet 5.5", "Auto"); the whole ones are in their menus, titles and accessible names. The context meter sits
// on the hint line below. Enter sends, Shift+Enter is a new line. While a request waits for an answer the box is
// one line with Stop (`waiting`): what was typed or picked stays in this component's state,
// a draft for each chat (`null`: the new one), so no chat shows or sends another's.
// While a turn runs (one at a time, app-wide) the field and the menus are disabled. A refused send keeps the text
// (main raises the notice); a started one clears it.
//
// Skills (Task 7, `skills.feature.md`, composer-skill-picker): the Skill menu (a popover: its search field sits
// inside, which a menu's type-ahead would take over) lists "Write a message" and main's skills switched on, under
// their category headings (Phase 8 Task 5, `agent-data.feature.md`, Skills library); the search narrows them.
// Picking one swaps the message field for the skill's description and the inputs it declares (each optional;
// Enter in one runs it), and Send for Run. Run sends only the skill's id and its inputs: main renders the skill.
// A skill picked and then switched off drops back to the message field.
//
// The Model and Effort menus (the vendored Base UI `dropdown-menu`) write the same settings Settings writes
// (`agentActions.setModel` on the route in use, `agentActions.setReasoningEffort`), so they show what Settings
// shows: main's state, changed when it comes back. Effort is disabled when only Auto is offered. A refusal says
// "That choice could not be saved."
//
// @-attached tabs (Phase 11 Task 9, `agent-attach.feature.md`): typing `@` at the start of a word, or the Attach
// button, opens a menu of the other open web tabs main lists (title as React text, and origin); picking one asks
// main to attach it (to the selected chat, or the new chat the next message starts) and drops the `@` typed. The
// chips show each attachment's (untrusted) title, origin and state, with Detach. The user alone attaches: nothing
// the model says reaches this menu. The menu is a labelled group of buttons (Tab moves through them, Escape closes
// it), not an ARIA menu.

/** The `@` menu: main's list (`null` while it loads), a refusal to show, and where the `@` was typed. */
interface AttachMenu {
  readonly tabs: readonly AgentAttachableTab[] | null;
  readonly message: string | null;
  /** The caret just after the typed `@` (dropped when a tab is picked); `null` from the button. */
  readonly at: number | null;
}

/** What is typed and picked in one chat, and not sent. */
interface Draft {
  readonly text: string;
  readonly skillId: string;
  /** The page the skill was picked for: kept here, as the form goes while a request waits. */
  readonly pickedPage: PageRef | null;
  readonly fields: SkillFieldValues;
}

const EMPTY_DRAFT: Draft = { text: '', skillId: '', pickedPage: null, fields: {} };

const SAVE_FAILED = 'That choice could not be saved.';

const QUIET_TEXT = 'tw:m-0 tw:px-2 tw:py-1 tw:text-xs tw:text-muted-foreground';

const FIELD =
  'tw:w-full tw:min-w-0 tw:rounded-md tw:border tw:border-border tw:bg-background tw:px-2 tw:py-1 tw:text-sm tw:text-foreground tw:placeholder:text-faint tw:focus-visible:outline-2 tw:focus-visible:outline-offset-1 tw:focus-visible:outline-primary tw:disabled:text-disabled tw:forced-colors:disabled:text-graytext';

function AttachmentChips({ chatId, attachments }: { readonly chatId: string | null; readonly attachments: readonly AgentAttachmentView[] }) {
  if (attachments.length === 0) return null;
  return (
    <Attachments data-testid="agent-attachments">
      {attachments.map((attachment) => {
        const name = attachmentName(attachment);
        const state = AGENT_ATTACHMENT_STATE_LABELS[attachment.state];
        const stale = attachment.state === 'changed' || attachment.state === 'closed';
        return (
          <Attachment key={attachment.ref} className={stale ? 'tw:border-dashed tw:text-muted-foreground' : undefined} data-testid="agent-attachment" data-ref={attachment.ref} data-state={attachment.state}>
            <AttachmentInfo>
              <bdi dir="auto" className="tw:min-w-0 tw:font-medium" data-testid="agent-attachment-title">
                {name}
              </bdi>
              <span className="tw:text-faint" data-testid="agent-attachment-origin">
                {attachment.origin}
              </span>
              {state !== '' ? (
                <span className="tw:text-warn-ink" data-testid="agent-attachment-state">
                  {state}
                </span>
              ) : null}
            </AttachmentInfo>
            <AttachmentRemove data-testid="agent-attachment-detach" label={AGENT_ATTACH_WORDS.detach + ': ' + name} hint={AGENT_ATTACH_WORDS.detach} onClick={() => void agentActions.detachTab(chatId, attachment.ref)} />
          </Attachment>
        );
      })}
    </Attachments>
  );
}

function PlusIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function SparkleIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
    </svg>
  );
}

/** The Skill menu: its trigger names the skill picked; the search field and the choices sit inside. */
function SkillMenu({
  skills,
  skillId,
  disabled,
  pickerRef,
  onPick,
}: {
  readonly skills: readonly AgentSkillView[];
  readonly skillId: string;
  readonly disabled: boolean;
  readonly pickerRef?: RefObject<HTMLButtonElement | null>;
  readonly onPick: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const matching = pickerSkills(skills, query, skillId);
  const picked = pickedSkill(enabledSkills(skills), skillId);
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  // A turn that starts while the menu is open closes it (it does not open again when the turn ends).
  useEffect(() => {
    if (disabled) close();
  }, [disabled]);
  return (
    <Popover open={open && !disabled} onOpenChange={(next) => (next && !disabled ? setOpen(true) : close())}>
      <PopoverTrigger ref={pickerRef} data-testid="agent-skill-picker" aria-label={AGENT_TOOLBAR_WORDS.skillMenu + ': ' + (picked === null ? AGENT_TOOLBAR_WORDS.noSkill : skillDisplayName(picked))} title={AGENT_TOOLBAR_WORDS.skillMenu} disabled={disabled}>
        <SparkleIcon />
        <span className="tw:min-w-0" data-narrow={picked === null ? 'hide' : undefined}>
          {picked === null ? AGENT_TOOLBAR_WORDS.skill : skillDisplayName(picked)}
        </span>
      </PopoverTrigger>
      <PopoverContent data-testid={AGENT_CHAT_TEST_IDS.skillMenu} aria-label={AGENT_TOOLBAR_WORDS.skillMenu}>
        <input
          type="search"
          className={FIELD}
          data-testid="agent-skill-search"
          aria-label={SKILL_LIBRARY_WORDS.searchPlaceholder}
          placeholder={SKILL_LIBRARY_WORDS.searchPlaceholder}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {query.trim() !== '' && matching.length === 0 ? (
          <p className={QUIET_TEXT} role="status" data-testid="agent-skill-no-match">
            {SKILL_LIBRARY_WORDS.noMatch}
          </p>
        ) : null}
        {skillOptionGroups(matching).map((group) => (
          <div key={group.label ?? ''} role="group" aria-label={group.label ?? AGENT_TOOLBAR_WORDS.noSkill} className="tw:flex tw:flex-col tw:gap-0.5">
            {group.label !== null ? <p className="tw:m-0 tw:px-2 tw:pt-1.5 tw:pb-0.5 tw:text-xs tw:font-semibold tw:text-faint">{group.label}</p> : null}
            {group.options.map((option) => (
              <Button
                key={option.value}
                variant="ghost"
                size="sm"
                className="tw:w-full tw:justify-start tw:text-start tw:text-foreground tw:wrap-anywhere"
                data-testid={AGENT_CHAT_TEST_IDS.skillOption}
                data-skill={option.value}
                aria-pressed={option.value === (picked?.id ?? '')}
                disabled={disabled}
                onClick={() => {
                  if (disabled) return;
                  onPick(option.value);
                  close();
                }}
              >
                {option.label}
              </Button>
            ))}
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/** The Model and Effort menus: what Settings shows, written the way Settings writes it. */
function ModelMenus({ setup, disabled, onFailed }: { readonly setup: AgentSetupView; readonly disabled: boolean; readonly onFailed: (failed: boolean) => void }) {
  const [open, setOpen] = useState<'model' | 'effort' | null>(null);
  const effort = reasoningSelect(setup);
  const noModels = setup.allowedModels.length === 0;
  // A turn that starts while a menu is open (from a card, the palette or another window) closes it, and no pick
  // made in it while disabled writes a setting. A menu that goes away (no models, or no effort for this model)
  // is closed too, so it never comes back open by itself.
  useEffect(() => {
    if (disabled || noModels) setOpen(null);
    else if (effort.disabled) setOpen((current) => (current === 'effort' ? null : current));
  }, [disabled, noModels, effort.disabled]);
  // One menu's close never closes the other.
  const openChange = (menu: 'model' | 'effort') => (next: boolean) => setOpen((current) => (next && !disabled ? menu : current === menu ? null : current));
  if (noModels) return null;
  const model = modelLabel(setup.modelId, setup.chatgpt.models);
  const effortLabel = effort.options.find((option) => option.value === effort.value)?.label ?? effort.value;
  // The button stays short, so the toolbar keeps to its row: "Auto", not "Auto (the model's default)".
  const effortShort = effort.value === 'auto' ? AGENT_TOOLBAR_WORDS.effortAuto : effortLabel;
  return (
    <>
      <DropdownMenu open={open === 'model' && !disabled} onOpenChange={openChange('model')} disabled={disabled}>
        <DropdownMenuTrigger className="tw:px-1" data-testid={AGENT_CHAT_TEST_IDS.modelMenu} aria-label={AGENT_TOOLBAR_WORDS.modelMenu + ': ' + model} title={AGENT_TOOLBAR_WORDS.modelMenu + ': ' + model} disabled={disabled}>
          <AgentLogo name={modelLogo(setup.modelId)} />
          <span className="tw:min-w-0">{modelShortLabel(setup.modelId, setup.chatgpt.models)}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent aria-label={AGENT_TOOLBAR_WORDS.modelMenu}>
          <DropdownMenuRadioGroup
            value={setup.modelId}
            onValueChange={(value: unknown) => {
              if (!disabled && typeof value === 'string' && value !== setup.modelId) void agentActions.setModel(setup.route, value as AgentSetupView['modelId']).then((stored) => onFailed(!stored));
            }}
          >
            {modelOptionGroups(setup).map((group) => (
              <DropdownMenuGroup key={group.label ?? ''}>
                {group.label !== null ? <DropdownMenuLabel>{group.label}</DropdownMenuLabel> : null}
                {group.options.map((option) => (
                  <DropdownMenuRadioItem key={option.value} value={option.value} data-testid={AGENT_CHAT_TEST_IDS.modelOption} data-value={option.value}>
                    <span className="tw:flex tw:min-w-0 tw:items-center tw:gap-2">
                      <AgentLogo name={modelLogo(option.value)} />
                      <span className="tw:min-w-0">{option.label}</span>
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuGroup>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <DropdownMenu open={open === 'effort' && !disabled && !effort.disabled} onOpenChange={openChange('effort')} disabled={disabled || effort.disabled}>
        <DropdownMenuTrigger
          className="tw:px-1"
          data-testid={AGENT_CHAT_TEST_IDS.effortMenu}
          aria-label={AGENT_TOOLBAR_WORDS.effortMenu + ': ' + effortLabel}
          title={effort.unavailable ?? AGENT_TOOLBAR_WORDS.effortMenu + ': ' + effortLabel}
          disabled={disabled || effort.disabled}
        >
          <span className="tw:min-w-0">{effortShort}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent aria-label={AGENT_TOOLBAR_WORDS.effortMenu}>
          <DropdownMenuRadioGroup
            value={effort.value}
            onValueChange={(value: unknown) => {
              const level = typeof value === 'string' ? reasoningChoice(value) : null;
              if (!disabled && level !== null && level !== effort.value) void agentActions.setReasoningEffort(level).then((stored) => onFailed(!stored));
            }}
          >
            {effort.options.map((option) => (
              <DropdownMenuRadioItem key={option.value} value={option.value} data-testid={AGENT_CHAT_TEST_IDS.effortOption} data-value={option.value}>
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <p className={QUIET_TEXT}>{effort.hint}</p>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

export function AgentComposer({
  chatId,
  running,
  waiting = false,
  stopChatId,
  inputRef,
  pickerRef,
  skills = [],
  attachments = [],
  setup,
  active = null,
  skillPage = null,
  skillTab = null,
}: {
  /** The selected chat (`null`: the next message starts a new one). */
  readonly chatId: string | null;
  readonly running: boolean;
  /** Whether a request waits for the user's answer (its card is above): the box is one line with Stop. */
  readonly waiting?: boolean;
  /** The running chat, for Stop. */
  readonly stopChatId: string | null;
  readonly inputRef: RefObject<HTMLTextAreaElement | null>;
  /** The Skill menu's button, which takes focus in the message field's place while a skill is picked. */
  readonly pickerRef?: RefObject<HTMLButtonElement | null>;
  /** The skills main lists (`AgentState.skills`). */
  readonly skills?: readonly AgentSkillView[];
  /** The selected chat's attached tabs, or the new chat's (`AgentState.draftAttachments`). */
  readonly attachments?: readonly AgentAttachmentView[];
  /** The model and reasoning settings, for the Model and Effort menus (absent: no menus). */
  readonly setup?: AgentSetupView;
  /** The selected chat, for the context ring. */
  readonly active?: AgentActiveChatView | null;
  /** The page a skill would run on (`skillPage` in `agent-view.ts`; `null`: the chat's tab is closed). */
  readonly skillPage?: PageRef | null;
  /** That page's tab (`skillTab` in `agent-view.ts`). */
  readonly skillTab?: SkillTab | null;
}) {
  const [drafts, setDrafts] = useState<ReadonlyMap<string | null, Draft>>(new Map());
  const { text, skillId, pickedPage, fields } = drafts.get(chatId) ?? EMPTY_DRAFT;
  // Of the chat this render shows: an answer that comes after a switch still changes the draft it is about.
  const edit = (change: (draft: Draft) => Partial<Draft>) =>
    setDrafts((all) => {
      const draft = all.get(chatId) ?? EMPTY_DRAFT;
      return new Map(all).set(chatId, { ...draft, ...change(draft) });
    });
  const [sending, setSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [menu, setMenu] = useState<AttachMenu | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  // Counts menu openings (and chat switches): a list or attach answer for an earlier one (another chat's) is dropped.
  const menuOpenings = useRef(0);
  // Counts chat switches only: a refusal for a pick in this chat is shown even if the menu was closed and opened again meanwhile.
  const chatSwitches = useRef(0);
  const wasRunning = useRef(running);
  const full = attachments.length >= MAX_CHAT_ATTACHMENTS;
  const offered = enabledSkills(skills);
  const skill = pickedSkill(offered, skillId);
  const busy = running || sending;

  // Back from a turn: focus returns to the field (the Skill menu's button while a skill is picked) if
  // disabling it had dropped focus.
  useEffect(() => {
    if (wasRunning.current && !running) {
      setStopping(false);
      if (focusIsNowhere('.agent-foot, .agent-chat, [data-testid="agent-approval"]')) (inputRef.current ?? pickerRef?.current)?.focus();
    }
    wasRunning.current = running;
  }, [running, inputRef, pickerRef]);

  const send = () => {
    if (!canSend(text, running, sending)) return;
    setSending(true);
    void agentActions.send(chatId, text).then((result) => {
      setSending(false);
      if (result === 'started') edit(() => ({ text: '' }));
    });
  };
  const runSkill = () => {
    if (skill === null || running || sending) return;
    setSending(true);
    void agentActions.send(chatId, skillRequest(skill, fields, skillPage)).then((result) => {
      setSending(false);
      if (result === 'started') edit(() => ({ skillId: '', fields: {} }));
    });
  };
  const stop = () => {
    if (stopChatId === null || stopping) return;
    setStopping(true);
    void agentActions.stop(stopChatId).then((stopped) => {
      if (!stopped) setStopping(false);
    });
  };

  // ---- The `@` menu ----
  const openMenu = (at: number | null) => {
    const opening = ++menuOpenings.current;
    setMenu({ tabs: null, message: full ? AGENT_ATTACH_WORDS.full : null, at });
    if (full) return;
    void agentActions.attachableTabs(chatId).then((tabs) => {
      if (opening === menuOpenings.current) setMenu((current) => (current === null ? null : { ...current, tabs }));
    });
  };
  const closeMenu = () => {
    focusMenuOnList.current = null;
    setMenu(null);
  };
  // Escape out of the menu: focus goes back to the message field (the Skill menu's button while a skill is picked).
  const escapeMenu = () => {
    closeMenu();
    (inputRef.current ?? pickerRef?.current)?.focus();
  };
  // A turn that starts (here or anywhere) closes the menu: no tab is attached mid-turn.
  useEffect(() => {
    if (busy) closeMenu();
  }, [busy]);
  // Opened from its button, the menu takes focus once its tabs are listed (it sits above the field and the
  // button, so Tab from the button would leave it): its first tab, else the menu itself. The request belongs to
  // that one opening: closing the menu, or an `@` opening, never inherits it.
  const focusMenuOnList = useRef<number | null>(null);
  const menuBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (menu === null || focusMenuOnList.current !== menuOpenings.current || (menu.tabs === null && menu.message === null)) return;
    focusMenuOnList.current = null;
    const first = menuBox.current?.querySelector<HTMLButtonElement>('[data-testid="agent-attach-option"]');
    (first ?? menuBox.current)?.focus();
  }, [menu]);
  // Another chat selected: its own menu, if any, starts afresh.
  useEffect(() => {
    menuOpenings.current += 1;
    chatSwitches.current += 1;
    closeMenu();
  }, [chatId]);
  const attach = (tab: AgentAttachableTab) => {
    if (busy) return;
    const at = menu?.at ?? null;
    const opening = menuOpenings.current;
    const switches = chatSwitches.current;
    void agentActions.attachTab(chatId, tab.tabId, tab.origin).then((result) => {
      if (switches !== chatSwitches.current) return;
      if (result !== 'attached') {
        setMenu((current) => (current === null ? null : { ...current, message: AGENT_ATTACH_MESSAGES[result] }));
        return;
      }
      if (opening !== menuOpenings.current) return;
      setMenu(null);
      // The `@` that opened the menu is replaced by the chip.
      if (at !== null) edit((draft) => ({ text: withoutAtTrigger(draft.text, at).text }));
      inputRef.current?.focus();
    });
  };

  const attachMenu =
    menu !== null ? (
      <div
        ref={menuBox}
        tabIndex={-1}
        className="tw:flex tw:max-h-60 tw:w-full tw:flex-col tw:gap-0.5 tw:overflow-y-auto tw:rounded-lg tw:border tw:border-border tw:bg-muted tw:p-1 tw:focus-visible:outline-2 tw:focus-visible:outline-primary"
        role="group"
        aria-label={AGENT_ATTACH_WORDS.menuLabel}
        data-testid="agent-attach-menu"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            escapeMenu();
          }
        }}
      >
        {menu.message !== null ? (
          <p className={QUIET_TEXT} role="status" data-testid="agent-attach-message">
            {menu.message}
          </p>
        ) : null}
        {menu.tabs !== null && menu.tabs.length === 0 && menu.message === null ? (
          <p className={QUIET_TEXT} role="status" data-testid="agent-attach-none">
            {AGENT_ATTACH_WORDS.none}
          </p>
        ) : null}
        {(menu.tabs ?? []).map((tab) => (
          <Button key={tab.tabId} variant="ghost" size="sm" className="tw:w-full tw:flex-wrap tw:justify-between tw:text-start tw:text-foreground" data-testid="agent-attach-option" data-tab-id={tab.tabId} disabled={busy} onClick={() => attach(tab)}>
            <bdi dir="auto" className="tw:min-w-0 tw:wrap-anywhere">
              {attachmentName(tab)}
            </bdi>
            <span className="tw:text-xs tw:text-faint">{tab.origin}</span>
          </Button>
        ))}
      </div>
    ) : null;

  const stopButton = (
    <Button variant="inverse" size="round" data-testid="agent-stop" aria-label={AGENT_TOOLBAR_WORDS.stop} title={AGENT_TOOLBAR_WORDS.stop} disabled={stopping || stopChatId === null} onClick={stop}>
      <StopSquareIcon />
    </Button>
  );
  if (waiting) {
    return (
      <div className="agent-waiting" data-testid={AGENT_POLISH_TEST_IDS.waiting}>
        <span>{AGENT_APPROVAL_WORDS.waiting}</span>
        {stopButton}
      </div>
    );
  }

  return (
    <div className="tw:flex tw:min-w-0 tw:flex-col tw:gap-1">
      <PromptInput data-testid="agent-composer" data-mode={skill !== null ? 'skill' : 'message'} busy={busy} onSubmit={skill !== null ? runSkill : send}>
        {attachMenu !== null || attachments.length > 0 || skill !== null ? (
          <PromptInputHeader>
            {attachMenu}
            <AttachmentChips chatId={chatId} attachments={attachments} />
            {skill !== null ? (
              <div className="tw:flex tw:w-full tw:min-w-0 tw:flex-col tw:gap-1.5" data-testid="agent-skill">
                <p className="tw:m-0 tw:text-sm tw:text-muted-foreground tw:wrap-anywhere" data-testid="agent-skill-description">
                  {[skill.description, skill.pageNote, skillChatNote(active)].filter((part) => part !== '').join(' ')}
                </p>
                {skill.inputs.map((input) => (
                  <input
                    key={input.slot}
                    className={FIELD}
                    data-testid={'agent-skill-input-' + input.slot}
                    aria-label={input.label}
                    placeholder={input.placeholder ?? input.label}
                    maxLength={SKILL_SLOT_MAX_CHARS[input.slot]}
                    value={fields[input.slot] ?? ''}
                    disabled={busy}
                    onChange={(event) => edit(() => ({ fields: { ...fields, [input.slot]: event.target.value } }))}
                  />
                ))}
                {/* Last, next to Run: in a low panel the foot scrolls, and what Run is about shows with it. */}
                <SkillTarget picked={pickedPage} page={skillPage} tab={skillTab} />
              </div>
            ) : null}
          </PromptInputHeader>
        ) : null}
        {skill === null ? (
          <PromptInputTextarea
            ref={inputRef}
            data-testid="agent-input"
            aria-label="Message the agent"
            placeholder={running ? AGENT_TOOLBAR_WORDS.placeholderRunning : AGENT_TOOLBAR_WORDS.placeholder}
            rows={2}
            maxLength={CHAT_TEXT_MAX_CHARS}
            value={text}
            disabled={busy}
            onChange={(event) => {
              const value = event.target.value;
              edit(() => ({ text: value }));
              // `@` typed at the start of a word opens the attach menu (it stays in the text unless a tab is picked).
              const caret = event.target.selectionStart ?? value.length;
              if (value.length > text.length && atMenuTrigger(value, caret)) openMenu(caret);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && menu !== null) {
                event.preventDefault();
                closeMenu();
                return;
              }
              if (composerKey({ key: event.key, shiftKey: event.shiftKey, isComposing: event.nativeEvent.isComposing }) === 'send') {
                event.preventDefault();
                send();
              }
            }}
          />
        ) : null}
        {/* One row at every panel width with the catalogue's models; a longer name wraps among the menus. */}
        <PromptInputFooter className="tw:flex-nowrap tw:items-center" data-testid={AGENT_CHAT_TEST_IDS.toolbar}>
          <PromptInputTools className="tw:flex-1">
            <PromptInputButton
              label={AGENT_ATTACH_WORDS.button}
              data-testid="agent-attach"
              aria-expanded={menu !== null}
              disabled={busy}
              onClick={() => {
                if (menu !== null) return closeMenu();
                openMenu(null);
                focusMenuOnList.current = menuOpenings.current;
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && menu !== null) {
                  event.preventDefault();
                  escapeMenu();
                }
              }}
            >
              <PlusIcon />
            </PromptInputButton>
            {offered.length > 0 ? (
              <SkillMenu
                skills={skills}
                skillId={skill === null ? '' : skill.id}
                disabled={busy}
                pickerRef={pickerRef}
                onPick={(id) => edit(() => ({ skillId: id, pickedPage: skillPage, fields: {} }))}
              />
            ) : null}
            {setup !== undefined ? <ModelMenus setup={setup} disabled={busy} onFailed={setSaveFailed} /> : null}
          </PromptInputTools>
          <PromptInputTools className="tw:shrink-0 tw:flex-nowrap">
            {running ? (
              stopButton
            ) : skill !== null ? (
              <PromptInputSubmit label={AGENT_TOOLBAR_WORDS.run} data-testid="agent-skill-run" disabled={sending} icon={<SendIcon />} />
            ) : (
              <PromptInputSubmit label={AGENT_TOOLBAR_WORDS.send} data-testid="agent-send" disabled={!canSend(text, running, sending)} icon={<SendIcon />} />
            )}
          </PromptInputTools>
        </PromptInputFooter>
      </PromptInput>
      {saveFailed ? (
        <p className={QUIET_TEXT} role="status" data-testid={AGENT_CHAT_TEST_IDS.toolbarMessage}>
          {SAVE_FAILED}
        </p>
      ) : (
        <div className="tw:flex tw:min-w-0 tw:flex-wrap tw:items-center tw:justify-between tw:gap-x-2 tw:px-2">
          <p className="tw:m-0 tw:text-xs tw:text-faint">{AGENT_TOOLBAR_WORDS.hint}</p>
          <AgentContextMeter active={active} />
        </div>
      )}
    </div>
  );
}
