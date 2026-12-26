import { useCallback, useRef, useState, type FocusEvent as ReactFocusEvent, type RefObject } from 'react';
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
import { FIELD, QUIET_TEXT } from './composer-classes';

interface PopupProps {
  readonly id: string;
  readonly anchor: RefObject<HTMLButtonElement | null>;
  readonly close: () => void;
}

// A keyboard shortcut or assistive tool can move focus without a
// pointer press. Leave the receiving control ready for its first key.
function usePopupFocus(anchor: PopupProps['anchor'], close: () => void) {
  const moving = useRef(false);
  return {
    onBlurCapture(event: ReactFocusEvent<HTMLDivElement>) {
      const next = event.relatedTarget;
      if (!next || next === anchor.current || event.currentTarget.contains(next)) return;
      // activeElement may still be the body until the new field receives focus.
      moving.current = true;
      close();
    },
    finalFocus: () => moving.current ? false : anchor.current,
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
                variant="ghost"
                size="sm"
                className="tw:w-full tw:justify-start tw:text-start tw:text-foreground tw:wrap-anywhere"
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

/** The Model and Effort menus use the choices offered in Agent Settings. */
export function ModelMenu({ id, anchor, close, choice, focus, setup, effort, onFailed }: PopupProps & {
  readonly choice: 'model' | 'effort';
  readonly focus: 'first' | 'last' | 'popup';
  readonly setup: AgentSetupView;
  readonly effort: ReturnType<typeof reasoningSelect>;
  readonly onFailed: (failed: boolean) => void;
}) {
  const focusProps = usePopupFocus(anchor, close);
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
      const options = popup.querySelectorAll<HTMLElement>('[role="menuitemradio"]');
      options[focus === 'first' ? 0 : options.length - 1]?.focus();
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
        aria-label={choice === 'model' ? AGENT_TOOLBAR_WORDS.modelMenu : AGENT_TOOLBAR_WORDS.effortMenu}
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
