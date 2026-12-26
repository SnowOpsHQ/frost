import { useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { AgentSetupView, AgentSkillView } from '@app/specs/agent-session.spec';
import { AGENT_CHAT_TEST_IDS, AGENT_TOOLBAR_WORDS } from '@app/specs/agent-panel.spec';
import { modelLabel, modelLogo, modelShortLabel, reasoningSelect, skillDisplayName } from '../../agent-view';
import { focusIsNowhere } from '../../hooks/useHeldFocus';
import { cn } from '../../lib/cn';
import { Button, type ButtonProps } from '../ui/button';
import { AgentLogo } from './AgentLogo';

function SparkleIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
    </svg>
  );
}

type Menu = 'skill' | 'model' | 'effort';
type Request = { readonly menu: Menu; readonly focus: 'first' | 'last' | 'popup' };
type Buttons = typeof import('./AgentMenus') | 'failed' | null;

/** Stable toolbar buttons. Loading a popup never replaces a focused
 * control, and typing in the composer does no work for closed menus. */
export function ComposerMenus({ menus, skills, showSkills, picked, setup, disabled, pickerRef, fallbackRef, onPick, onFailed }: {
  readonly menus: Buttons;
  readonly skills: readonly AgentSkillView[];
  readonly showSkills: boolean;
  readonly picked: AgentSkillView | null;
  readonly setup: AgentSetupView | undefined;
  readonly disabled: boolean;
  readonly pickerRef?: RefObject<HTMLButtonElement | null>;
  readonly fallbackRef: RefObject<HTMLElement | null>;
  readonly onPick: (id: string) => void;
  readonly onFailed: (failed: boolean) => void;
}) {
  const local = useRef<HTMLButtonElement>(null);
  const skill = pickerRef ?? local;
  const model = useRef<HTMLButtonElement>(null);
  const effort = useRef<HTMLButtonElement>(null);
  const popupId = useId();
  const [request, setRequest] = useState<Request | null>(null);
  const focused = useRef(false);
  const levels = setup?.allowedModels.length ? reasoningSelect(setup) : null;
  const unavailable = disabled || (request?.menu === 'skill' ? !showSkills : !levels || (request?.menu === 'effort' && levels.disabled));
  const active = !unavailable && menus && menus !== 'failed' ? request : null;
  const close = () => setRequest(null);
  useLayoutEffect(() => {
    if (menus === 'failed') {
      if (focused.current && focusIsNowhere('.agent-foot')) fallbackRef.current?.focus();
      focused.current = false;
    }
    if (request && (unavailable || menus === 'failed')) setRequest(null);
  }, [menus, request, unavailable, fallbackRef]);
  if (menus === 'failed') return null;

  const button = (name: Menu, props: ButtonProps & { 'data-testid': string }) => {
    const pending = request?.menu === name && !menus;
    const expanded = active?.menu === name;
    return (
      <Button
        {...props}
        variant="ghost"
        size="xs"
        className={cn('tw:max-w-full tw:gap-1 tw:wrap-anywhere', props.className)}
        data-slot={name === 'skill' ? 'popover-trigger' : 'dropdown-menu-trigger'}
        aria-haspopup={name === 'skill' ? 'dialog' : 'menu'}
        aria-expanded={expanded}
        aria-controls={expanded ? popupId : undefined}
        aria-busy={pending || undefined}
        onFocus={() => { focused.current = true; }}
        onBlur={() => {
          focused.current = false;
          if (pending) close();
        }}
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          setRequest(pending || expanded ? null : { menu: name, focus: event.detail === 0 ? 'first' : 'popup' });
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape' && (pending || expanded)) {
            event.preventDefault();
            close();
          } else if (name === 'skill' && expanded && event.key === 'Tab') {
            if (event.shiftKey) close();
            else {
              event.preventDefault();
              document.getElementById(popupId)?.querySelector('input')?.focus();
            }
          } else if (name !== 'skill' && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            setRequest({ menu: name, focus: event.key === 'ArrowUp' ? 'last' : 'first' });
          }
        }}
      >
        {props.children}
        <svg className="tw:shrink-0" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </Button>
    );
  };
  const skillButton = showSkills ? button('skill', {
    ref: skill,
    'data-testid': 'agent-skill-picker',
    'aria-label': AGENT_TOOLBAR_WORDS.skillMenu + ': ' + (picked === null ? AGENT_TOOLBAR_WORDS.noSkill : skillDisplayName(picked)),
    title: AGENT_TOOLBAR_WORDS.skillMenu,
    disabled,
    children: (
      <>
        <SparkleIcon />
        <span className="tw:min-w-0" data-narrow={picked === null ? 'hide' : undefined}>
          {picked === null ? AGENT_TOOLBAR_WORDS.skill : skillDisplayName(picked)}
        </span>
      </>
    ),
  }) : null;
  const skillMenu = menus && active?.menu === 'skill' ? (
    <menus.SkillMenu id={popupId} anchor={skill} skills={skills} skillId={picked?.id ?? ''} close={close} onPick={onPick} />
  ) : null;
  if (!setup || !levels) return <>{skillButton}{skillMenu}</>;
  const label = AGENT_TOOLBAR_WORDS.modelMenu + ': ' + modelLabel(setup.modelId, setup.chatgpt.models);
  const effortLabel = levels.options.find((option) => option.value === levels.value)?.label ?? levels.value;
  const modelButton = button('model', {
    ref: model,
    'data-testid': AGENT_CHAT_TEST_IDS.modelMenu,
    'aria-label': label,
    title: label,
    className: 'tw:px-1',
    disabled,
    children: (
      <>
        <AgentLogo name={modelLogo(setup.modelId)} />
        <span className="tw:min-w-0">{modelShortLabel(setup.modelId, setup.chatgpt.models)}</span>
      </>
    ),
  });
  const effortButton = button('effort', {
    ref: effort,
    'data-testid': AGENT_CHAT_TEST_IDS.effortMenu,
    'aria-label': AGENT_TOOLBAR_WORDS.effortMenu + ': ' + effortLabel,
    title: levels.unavailable ?? AGENT_TOOLBAR_WORDS.effortMenu + ': ' + effortLabel,
    className: 'tw:px-1',
    disabled: disabled || levels.disabled,
    children: <span className="tw:min-w-0">{levels.value === 'auto' ? AGENT_TOOLBAR_WORDS.effortAuto : effortLabel}</span>,
  });
  return (
    <>
      {skillButton}
      {modelButton}
      {effortButton}
      {skillMenu}
      {menus && active && active.menu !== 'skill' ? (
        <menus.ModelMenu
          id={popupId}
          anchor={active.menu === 'model' ? model : effort}
          choice={active.menu}
          focus={active.focus}
          close={close}
          setup={setup}
          effort={levels}
          onFailed={onFailed}
        />
      ) : null}
    </>
  );
}
