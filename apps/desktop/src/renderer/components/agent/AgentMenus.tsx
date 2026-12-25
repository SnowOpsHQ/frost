import { useEffect, useState, type RefObject } from 'react';
import type { AgentSetupView, AgentSkillView } from '@app/specs/agent-session.spec';
import { AGENT_CHAT_TEST_IDS, AGENT_TOOLBAR_WORDS } from '@app/specs/agent-panel.spec';
import { SKILL_LIBRARY_WORDS } from '@app/specs/agent-data.spec';
import { agentActions } from '../../agent-actions';
import {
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
} from '../../agent-view';
import { Button } from '../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { AgentLogo } from './AgentLogo';
import { FIELD, QUIET_TEXT } from './composer-classes';

// Keep the popover and dropdown libraries in the on-demand Agent Panel views.
// A user can already focus the message field and type while these controls load.

function SparkleIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
    </svg>
  );
}

/** The Skill menu: its trigger names the skill picked; the search field and the choices sit inside. */
export function SkillMenu({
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
export function ModelMenus({ setup, disabled, onFailed }: { readonly setup: AgentSetupView; readonly disabled: boolean; readonly onFailed: (failed: boolean) => void }) {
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
