import { useCallback, useContext, useId, useRef, useState, type FocusEvent as ReactFocusEvent, type ReactNode, type RefObject } from 'react';
import type { AgentSetupView, AgentSkillView } from '@app/specs/agent-session.spec';
import { AGENT_CHAT_TEST_IDS, AGENT_TOOLBAR_WORDS } from '@app/specs/agent-panel.spec';
import { SKILL_LIBRARY_WORDS } from '@app/specs/agent-data.spec';
import { agentActions } from '../../agent-actions';
import {
  modelLogo,
  modelOptionGroups,
  pickerSkills,
  reasoningChoice,
  type reasoningSelect,
  skillOptionGroups,
} from '../../agent-view';
import { Button } from '../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem } from '../ui/dropdown-menu';
import { Popover, PopoverContent } from '../ui/popover';
import { AgentLogo } from './AgentLogo';
import { MoreIcon } from './agent-icons';
import { AgentPanelVisible } from './useAgentPanel';
import { FIELD, QUIET_TEXT } from './composer-classes';

interface PopupProps {
  readonly id: string;
  readonly anchor: RefObject<HTMLButtonElement | null>;
  readonly close: () => void;
}

// A keyboard shortcut or assistive tool can move focus without a
// pointer press. Leave the receiving control ready for its first key.
function usePopupFocus(anchor: PopupProps['anchor'], close: () => void, takesFocus?: RefObject<boolean>) {
  const moving = useRef(false);
  return {
    onBlurCapture(event: ReactFocusEvent<HTMLDivElement>) {
      const next = event.relatedTarget;
      if (!next || next === anchor.current || event.currentTarget.contains(next)) return;
      // activeElement may still be the body until the new field receives focus.
      moving.current = true;
      close();
    },
    finalFocus: () => moving.current || takesFocus?.current ? false : anchor.current,
  };
}

// Positioning can reduce the available height after the first keyboard
// choice has focus. Reveal the current choice without moving focus.
function revealChoice(popup: HTMLDivElement | null) {
  if (!popup || typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver(() => {
    const item = document.activeElement;
    if (item instanceof HTMLElement && item !== popup && popup.contains(item)) {
      item.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  });
  observer.observe(popup);
  return () => observer.disconnect();
}

/** Only the open picker holds search state. */
export function SkillMenu({ id, anchor, close, skills, skillId, onPick }: PopupProps & {
  readonly skills: readonly AgentSkillView[];
  readonly skillId: string;
  readonly onPick: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const matching = pickerSkills(skills, query, skillId);
  const focusProps = usePopupFocus(anchor, close);
  return (
    <Popover open onOpenChange={(next, details) => {
      if (next) return;
      // The button handles its own click, including a second press.
      const target = details.event instanceof FocusEvent ? details.event.relatedTarget : details.event.target;
      if (target instanceof Node && anchor.current?.contains(target)) return;
      close();
    }}>
      <PopoverContent
        ref={revealChoice}
        id={id}
        anchor={anchor}
        initialFocus={false}
        {...focusProps}
        data-testid={AGENT_CHAT_TEST_IDS.skillMenu}
        aria-label={AGENT_TOOLBAR_WORDS.skillMenu}
        onKeyDownCapture={(event) => {
          if (event.key !== 'Tab') return;
          const items = event.currentTarget.querySelectorAll<HTMLElement>('input, button');
          const fromPadding = event.shiftKey && event.target === event.currentTarget;
          if (!fromPadding && event.target !== items[event.shiftKey ? 0 : items.length - 1]) return;
          event.stopPropagation();
          if (event.shiftKey) event.preventDefault();
          anchor.current?.focus({ preventScroll: true });
          if (!event.shiftKey) close();
        }}
      >
        <input
          autoFocus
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
                variant="option"
                size="sm"
                data-testid={AGENT_CHAT_TEST_IDS.skillOption}
                data-skill={option.value}
                aria-pressed={option.value === skillId}
                onClick={() => {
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

type MenuFocus = 'first' | 'last' | 'popup';

/** Keep the button and its place in the tab order while the menu mounts on demand. */
function AnchoredMenu({ id, anchor, close, focus, label, compact, takesFocus, children }: PopupProps & {
  readonly focus: MenuFocus;
  readonly label: string;
  readonly compact?: boolean;
  readonly takesFocus?: RefObject<boolean>;
  readonly children: ReactNode;
}) {
  const focusProps = usePopupFocus(anchor, close, takesFocus);
  // The popup can take a frame to position. Accept keyboard navigation
  // immediately, without putting focus back on the first item later.
  const focusMenu = useCallback((popup: HTMLDivElement | null) => {
    if (!popup) return;
    queueMicrotask(() => {
      if (!popup.isConnected || (document.activeElement !== anchor.current && document.activeElement !== popup)) return;
      if (focus === 'popup') {
        popup.focus({ preventScroll: true });
        return;
      }
      const options = popup.querySelectorAll<HTMLElement>(':is([role="menuitemradio"], [role="menuitem"]):not([aria-disabled="true"], :disabled)');
      const option = options[focus === 'first' ? 0 : options.length - 1];
      (option ?? popup).focus();
    });
    return revealChoice(popup);
  }, [anchor, focus]);
  return (
    <DropdownMenu open onOpenChange={(next, details) => {
      if (next) return;
      if (details.reason === 'outside-press') {
        // A press on the modal backdrop dismisses only this menu. Do
        // not let the browser drop focus to the body on pointer-up.
        details.event.preventDefault();
        anchor.current?.focus({ preventScroll: true });
      }
      close();
    }}>
      <DropdownMenuContent
        ref={focusMenu}
        id={id}
        anchor={anchor}
        {...focusProps}
        compact={compact}
        side={compact ? 'bottom' : 'top'}
        align={compact ? 'end' : 'start'}
        aria-label={label}
        onKeyDownCapture={(event) => {
          if (event.key !== 'Tab') return;
          // Resume native tab order from the button, not the portal at
          // the end of the document. Shift+Tab returns to the button.
          if (event.shiftKey) event.preventDefault();
          event.stopPropagation();
          anchor.current?.focus({ preventScroll: true });
          close();
        }}
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Skills and each unselected chat need only a button while the menu is closed. */
export function MoreMenu({ label, title = label, testId, takesFocus, children }: {
  readonly label: string;
  readonly title?: string;
  readonly testId: string;
  readonly takesFocus?: RefObject<boolean>;
  readonly children: ReactNode | (() => ReactNode);
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [focus, setFocus] = useState<MenuFocus | null>(null);
  const visible = useContext(AgentPanelVisible);
  if (!visible && focus !== null) setFocus(null);
  const open = (next: MenuFocus) => {
    if (takesFocus) takesFocus.current = false;
    anchor.current?.focus({ preventScroll: true });
    setFocus(next);
  };
  return (
    <>
      <Button
        ref={anchor}
        variant="ghost"
        size="icon"
        data-slot="dropdown-menu-trigger"
        data-testid={testId}
        data-popup-open={focus !== null ? '' : undefined}
        aria-label={label}
        title={title}
        aria-haspopup="menu"
        aria-expanded={focus !== null}
        aria-controls={focus !== null ? id : undefined}
        onClick={(event) => focus ? setFocus(null) : open(event.detail === 0 ? 'first' : 'popup')}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            open(event.key === 'ArrowUp' ? 'last' : 'first');
          }
        }}
      >
        <MoreIcon className="agent-more-icon" />
      </Button>
      {focus && (
        <AnchoredMenu compact id={id} anchor={anchor} focus={focus} close={() => setFocus(null)} label={label} takesFocus={takesFocus}>
          {typeof children === 'function' ? children() : children}
        </AnchoredMenu>
      )}
    </>
  );
}

/** The Model and Effort menus use the choices offered in Agent Settings. */
export function ModelMenu({ id, anchor, close, choice, focus, setup, effort, onFailed }: PopupProps & {
  readonly choice: 'model' | 'effort';
  readonly focus: MenuFocus;
  readonly setup: AgentSetupView;
  readonly effort: ReturnType<typeof reasoningSelect>;
  readonly onFailed: (failed: boolean) => void;
}) {
  return (
    <AnchoredMenu id={id} anchor={anchor} close={close} focus={focus} label={choice === 'model' ? AGENT_TOOLBAR_WORDS.modelMenu : AGENT_TOOLBAR_WORDS.effortMenu}>
      {choice === 'model' ? (
        <DropdownMenuRadioGroup
          value={setup.modelId}
          onValueChange={(value: unknown) => {
            if (typeof value === 'string' && value !== setup.modelId) void agentActions.setModel(setup.route, value as AgentSetupView['modelId']).then((stored) => onFailed(!stored));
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
      ) : (
        <>
          <DropdownMenuRadioGroup
            value={effort.value}
            onValueChange={(value: unknown) => {
              const level = typeof value === 'string' ? reasoningChoice(value) : null;
              if (level !== null && level !== effort.value) void agentActions.setReasoningEffort(level).then((stored) => onFailed(!stored));
            }}
          >
            {effort.options.map((option) => (
              <DropdownMenuRadioItem key={option.value} value={option.value} data-testid={AGENT_CHAT_TEST_IDS.effortOption} data-value={option.value}>
                {option.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <p className={QUIET_TEXT}>{effort.hint}</p>
        </>
      )}
    </AnchoredMenu>
  );
}
