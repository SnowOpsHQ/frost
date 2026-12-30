import { useEffect, useRef, useState, type RefObject } from 'react';
import type { AgentActiveChatView, AgentAttachableTab, AgentAttachmentView, AgentSetupView, AgentSkillView } from '@app/specs/agent-session.spec';
import { AGENT_APPROVAL_WORDS, AGENT_ATTACH_MESSAGES, AGENT_ATTACH_WORDS, AGENT_ATTACHMENT_STATE_LABELS, AGENT_CHAT_TEST_IDS, AGENT_POLISH_TEST_IDS, AGENT_TOOLBAR_WORDS } from '@app/specs/agent-panel.spec';
import { MAX_CHAT_ATTACHMENTS } from '@app/specs/agent-tools.spec';
import { SCENERY_TEST_IDS } from '@app/specs/agent-scenery.spec';
import { CHAT_TEXT_MAX_CHARS } from '@app/specs/agent-session.spec';
import { SKILL_SLOT_MAX_CHARS, skillChatNote } from '@app/specs/skills.spec';
import type { PageRef } from '@app/specs/page-ref.spec';
import { agentActions } from '../../agent-actions';
import { focusIsNowhere } from '../../hooks/useHeldFocus';
import { useScenery } from '../../scenery';
import {
  atMenuTrigger,
  attachmentName,
  canSend,
  composerKey,
  enabledSkills,
  pickedSkill,
  skillRequest,
  withoutAtTrigger,
  type SkillFieldValues,
} from '../../agent-view';
import { Attachment, AttachmentInfo, AttachmentRemove, Attachments } from '../ai-elements/attachments';
import { PromptInput, PromptInputButton, PromptInputFooter, PromptInputHeader, PromptInputSubmit, PromptInputTextarea, PromptInputTools } from '../ai-elements/prompt-input';
import { Button } from '../ui/button';
import { ComposerMenus } from './ComposerMenus';
import { AgentContextMeter } from './AgentContextMeter';
import { SendIcon, StopSquareIcon } from './agent-icons';
import { FIELD, QUIET_TEXT } from './composer-classes';
import { SkillTarget, type SkillTab } from './SkillTarget';
import { ComposerScenery } from './scenery/ComposerScenery';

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
//
// Seasonal scenery (`agent-scenery.feature.md`): a scene stands on the box and lights its face, unless App Settings
// turned it off. Only decoration: it is told what is typed and sent, and nothing here waits for it.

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

export function AgentComposer({
  menus: controls,
  visible = true,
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
  blank = null,
  covered = false,
}: {
  /** Use the active chat while the menus load. Preserve a draft if loading fails. */
  readonly menus: typeof import('./AgentMenus') | 'failed' | null;
  /** The draft survives a hidden footer or dock. Its portaled menus must close. */
  readonly visible?: boolean;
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
  /** What the empty chat above the box shows, or `null` with anything else there: the scenery may rise over its blank part. */
  readonly blank?: string | null;
  /** A page in full screen is over the whole panel. */
  readonly covered?: boolean;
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
  const attachButton = useRef<HTMLButtonElement>(null);
  // Counts menu openings (and chat switches): a list or attach answer for an earlier one (another chat's) is dropped.
  const menuOpenings = useRef(0);
  // Counts chat switches only: a refusal for a pick in this chat is shown even if the menu was closed and opened again meanwhile.
  const chatSwitches = useRef(0);
  const wasRunning = useRef(running);
  const full = attachments.length >= MAX_CHAT_ATTACHMENTS;
  const offered = enabledSkills(skills);
  const skill = pickedSkill(offered, skillId);
  const busy = running || sending;
  const season = useScenery();
  const glow = useRef<HTMLCanvasElement>(null);
  const [sends, setSends] = useState(0);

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
    if (controls === 'failed' || !canSend(text, running, sending)) return;
    setSending(true);
    void agentActions.send(chatId, text).then((result) => {
      setSending(false);
      if (result !== 'started') return;
      edit(() => ({ text: '' }));
      setSends((count) => count + 1);
    });
  };
  const runSkill = () => {
    if (controls === 'failed' || skill === null || running || sending) return;
    setSending(true);
    void agentActions.send(chatId, skillRequest(skill, fields, skillPage)).then((result) => {
      setSending(false);
      if (result !== 'started') return;
      edit(() => ({ skillId: '', fields: {} }));
      setSends((count) => count + 1);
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
        {season !== null ? <canvas ref={glow} className="agent-scenery-glow" data-testid={SCENERY_TEST_IDS.glow} aria-hidden="true" /> : null}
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
        <PromptInputFooter data-testid={AGENT_CHAT_TEST_IDS.toolbar}>
          <PromptInputTools>
            <PromptInputButton
              ref={attachButton}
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
            <ComposerMenus
              menus={controls}
              skills={skills}
              showSkills={offered.length > 0}
              picked={skill}
              setup={setup}
              disabled={busy || !visible}
              pickerRef={pickerRef}
              fallbackRef={skill === null ? inputRef : attachButton}
              onPick={(id) => edit(() => ({ skillId: id, pickedPage: skillPage, fields: {} }))}
              onFailed={setSaveFailed}
            />
          </PromptInputTools>
          <PromptInputTools end>
            {running ? (
              stopButton
            ) : skill !== null ? (
              <PromptInputSubmit label={AGENT_TOOLBAR_WORDS.run} data-testid="agent-skill-run" disabled={controls === 'failed' || sending} icon={<SendIcon />} />
            ) : (
              <PromptInputSubmit label={AGENT_TOOLBAR_WORDS.send} data-testid="agent-send" disabled={controls === 'failed' || !canSend(text, running, sending)} icon={<SendIcon />} />
            )}
          </PromptInputTools>
        </PromptInputFooter>
      </PromptInput>
      {season !== null ? <ComposerScenery season={season} draft={chatId} text={text} sends={sends} blank={blank} covered={covered} field={inputRef} glow={glow} /> : null}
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
