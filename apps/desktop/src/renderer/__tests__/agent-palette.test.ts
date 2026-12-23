// Spec: specs/agent-panel.spec.ts (AGENT_PALETTE_*_ID), specs/command-palette.spec.ts (Registration API)
// Acceptance: specs/agent-panel.feature.md (agent-palette-actions), specs/skills.feature.md (skill-palette-actions),
// specs/agent-data.feature.md (Skills library)
import { describe, expect, test, vi } from 'vitest';
import { AGENT_PALETTE_NEW_CHAT_ID, AGENT_PALETTE_SETTINGS_ID, AGENT_PALETTE_SKILL_ID_PREFIX, AGENT_PALETTE_TOGGLE_ID } from '@app/specs/agent-panel.spec';
import { skillChatNote } from '@app/specs/skills.spec';
import { agentPaletteSources, onAgentPanelRequest, requestAgentPanel, setPaletteSkills, type AgentPanelRequest, type PaletteSkills } from '../agent-palette';
import { SKILLS } from './agent-fixtures';
import { builtinPaletteSources, type PaletteApi } from '../palette/builtins';
import { createPaletteRegistry, type PaletteContext } from '../palette/registry';

const ctx: PaletteContext = { state: null, tab: undefined, audit: null, sidebarOpen: false, chrome: { openPanel: vi.fn(), setSidebarOpen: vi.fn() } };

describe('agent palette actions', () => {
  test('agent-palette-actions', async () => {
    const request = vi.fn((_r: AgentPanelRequest) => undefined);
    const registry = createPaletteRegistry();
    // Registers beside the built-ins without a duplicate id.
    registry.register(...builtinPaletteSources(new Proxy({}, { get: () => vi.fn(async () => true) }) as PaletteApi));
    expect(() => registry.register(...agentPaletteSources(request))).not.toThrow();
    const actions = registry.resolve(ctx).filter((a) => a.id.startsWith('agent.'));
    expect(actions.map((a) => a.id)).toEqual([AGENT_PALETTE_TOGGLE_ID, AGENT_PALETTE_SETTINGS_ID, AGENT_PALETTE_NEW_CHAT_ID]);
    expect(actions[0]).toMatchObject({ label: 'Toggle AI agent', group: 'browser', focus: 'handler' });
    await actions[0]!.run(ctx);
    expect(request).toHaveBeenLastCalledWith({ kind: 'toggle' });
    await actions[1]!.run(ctx);
    expect(request).toHaveBeenLastCalledWith({ kind: 'settings' });
    await actions[2]!.run(ctx);
    expect(request).toHaveBeenLastCalledWith({ kind: 'new-chat' });
    // The default sends to every listening panel.
    const heard = vi.fn();
    const stop = onAgentPanelRequest(heard);
    requestAgentPanel({ kind: 'toggle' });
    expect(heard).toHaveBeenCalledExactlyOnceWith({ kind: 'toggle' });
    stop();
    requestAgentPanel({ kind: 'toggle' });
    expect(heard).toHaveBeenCalledOnce();
  });

  test('skill-palette-lists-enabled-only', async () => {
    const request = vi.fn((_r: AgentPanelRequest) => undefined);
    const off = { ...SKILLS[1]!, enabled: false };
    let current: PaletteSkills = { skills: [SKILLS[0]!, off, SKILLS[2]!], running: false };
    const registry = createPaletteRegistry();
    registry.register(...builtinPaletteSources(new Proxy({}, { get: () => vi.fn(async () => true) }) as PaletteApi));
    registry.register(...agentPaletteSources(request, () => current));
    const ids = () => registry.resolve(ctx).filter((a) => a.id.startsWith(AGENT_PALETTE_SKILL_ID_PREFIX)).map((a) => a.id);
    // A switched-off skill has no "Run skill" action; the others do.
    expect(ids()).toEqual(['agent.skill.audit-this-page', 'agent.skill.plain-skill']);
    // Switched on again (the panel's next state), it is back.
    current = { skills: SKILLS, running: false };
    expect(ids()).toEqual(SKILLS.map((skill) => `agent.skill.${skill.id}`));
    // Every skill switched off: none.
    current = { skills: SKILLS.map((skill) => ({ ...skill, enabled: false })), running: false };
    expect(ids()).toEqual([]);
  });

  test('skill-palette-actions', async () => {
    const request = vi.fn((_r: AgentPanelRequest) => undefined);
    let current: PaletteSkills = { skills: SKILLS, running: false };
    const registry = createPaletteRegistry();
    registry.register(...builtinPaletteSources(new Proxy({}, { get: () => vi.fn(async () => true) }) as PaletteApi));
    const unregister = registry.register(...agentPaletteSources(request, () => current));
    const skillActions = () => registry.resolve(ctx).filter((a) => a.id.startsWith(AGENT_PALETTE_SKILL_ID_PREFIX));
    // The user's own skills are marked "Your skill".
    expect(skillActions().map((a) => [a.id, a.label])).toEqual(SKILLS.map((skill) => [`agent.skill.${skill.id}`, skill.builtin ? `Run skill: ${skill.name}` : `Run skill: ${skill.name} (Your skill)`]));
    expect(skillActions()[0]!.detail?.(ctx)).toBe(SKILLS[0]!.description);
    // What the run sends is said before it runs, in the preview pane.
    expect(skillActions().map((a) => a.description)).toEqual(SKILLS.map((skill) => `Runs in the agent panel. ${skill.pageNote}`));
    await skillActions()[1]!.run(ctx);
    expect(request).toHaveBeenLastCalledWith({ kind: 'run-skill', skillId: 'rewrite-title-meta' });
    // In the chat it would run in (the chat of the tab on screen), what else goes with it is said first.
    const active = { id: 'c', tabId: 3, messages: [{}], attachments: [{}] } as unknown as PaletteSkills['active'];
    const on = { ...ctx, tab: { id: 3 } as PaletteContext['tab'] };
    current = { skills: SKILLS, running: false, active };
    expect(skillActions()[0]!.detail?.(on)).toBe(`${skillChatNote(active!)} ${SKILLS[0]!.description}`);
    // Another tab's chat: it runs in a new one.
    current = { skills: SKILLS, running: false, active: { ...active!, tabId: 99 } };
    expect(skillActions()[0]!.detail?.(on)).toBe(SKILLS[0]!.description);
    // Not offered while a turn runs; gone when main lists none.
    current = { skills: SKILLS, running: true };
    expect(skillActions()).toEqual([]);
    current = { skills: [], running: false };
    expect(skillActions()).toEqual([]);
    unregister();
    // The default source reads what the panel last told it.
    const panelRegistry = createPaletteRegistry();
    panelRegistry.register(...agentPaletteSources(request));
    setPaletteSkills({ skills: SKILLS.slice(0, 1), running: false });
    expect(panelRegistry.resolve(ctx).map((a) => a.id)).toContain('agent.skill.audit-this-page');
    setPaletteSkills({ skills: [], running: false });
    expect(panelRegistry.resolve(ctx).map((a) => a.id)).not.toContain('agent.skill.audit-this-page');
  });
});
