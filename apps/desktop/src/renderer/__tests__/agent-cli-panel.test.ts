// @vitest-environment jsdom
// Spec: specs/agent-panel.spec.ts (AGENT_ROUTE_LABELS, AGENT_ROUTE_GROUP_LABELS, AGENT_CLI_MODEL_LABELS, AGENT_CLI_WORDS)
// Acceptance: specs/agent-cli-panel.feature.md (contract specs/agent-cli.feature.md)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  AGENT_CLI_MODEL_LABELS,
  AGENT_CLI_WORDS,
  AGENT_REASONING_LABELS,
  AGENT_REASONING_UNAVAILABLE,
  AGENT_ROUTE_GROUP_LABELS,
  AGENT_ROUTE_LABELS,
  AGENT_SETUP_WORDS,
} from '@app/specs/agent-panel.spec';
import { AI_CHECKS_COPY } from '@app/specs/ai-checks.spec';
import { CHATGPT_UI } from '@app/specs/agent-chatgpt.spec';
import { CLI_EXECUTABLES, CLI_ROUTES, HTTP_MODEL_ROUTES, cliModelId, type CliRoute } from '@app/specs/agent-tools.spec';
import type { AiChecksState } from '@app/specs/ai-checks.schema';
import { setup } from './agent-fixtures';

const calls = vi.hoisted(() => ({
  setModel: vi.fn(async (..._args: unknown[]) => true),
  setReasoningEffort: vi.fn(async (..._args: unknown[]) => true),
  setKey: vi.fn(async (..._args: unknown[]) => 'stored' as const),
  clearKey: vi.fn(async (..._args: unknown[]) => true),
  setChatRetention: vi.fn(async (..._args: unknown[]) => 'saved' as const),
  deleteAllChats: vi.fn(async () => 'deleted' as const),
}));
vi.mock('../agent-actions', () => ({ agentActions: calls }));

const view = await import('../agent-view');
const { aiChecksCardView, costNote } = await import('../ai-checks-view');
const { AgentSettings } = await import('../components/agent/AgentSettings');
const { AgentChat } = await import('../components/agent/AgentChat');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const render = (element: ReturnType<typeof createElement>) => act(() => root.render(element));
const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const allByTestId = (id: string) => [...host.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
const flush = () => act(async () => undefined);
const pick = (el: HTMLElement | null, value: string) =>
  act(() => {
    const select = el as HTMLSelectElement;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
const settings = (s: ReturnType<typeof setup>, page: 'route' | 'keys' | 'settings' = 'route') => createElement(AgentSettings, { page, setup: s, grantsCount: 0, readToolsAllowed: true, chatRetention: '30d', onOpen: () => undefined });
/** What main reports for a CLI route: one default model, Auto only, `ready` = the executable was found. */
const onCli = (route: CliRoute, ready: boolean) => setup({ route, modelId: cliModelId(route), allowedModels: [cliModelId(route)], reasoning: { effort: 'auto', levels: ['auto'] }, ready });

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  for (const fn of Object.values(calls)) fn.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('specs/agent-model-logos.feature.md', () => {
  const logo = (field: 'agent-route' | 'agent-model') => byTestId(field)?.parentElement?.querySelector('[data-logo][aria-hidden="true"]')?.getAttribute('data-logo');

  test('agent-lab-logos', () => {
    for (const [modelId, lab] of [
      ['anthropic/claude-sonnet-5-5', 'anthropic'],
      ['openai/gpt-5', 'openai'],
      ['google/gemini-4-argon', 'google'],
      ['spacexai/grok-4.7', 'xai'],
    ] as const) {
      render(settings(setup({ modelId, allowedModels: [modelId] })));
      expect(logo('agent-route')).toBe('vercel');
      expect(logo('agent-model')).toBe(lab);
      expect((byTestId('agent-model') as HTMLSelectElement).labels?.[0]?.textContent).toBe('Model');
    }
    const modelId = 'chatgpt/gpt-5.5';
    render(settings(setup({ route: 'chatgpt', modelId, allowedModels: [modelId], chatgpt: { account: setup().chatgpt.account, models: [{ id: modelId, label: 'Claude' }] } })));
    expect(logo('agent-route')).toBe('openai');
    expect(logo('agent-model')).toBe('openai');
    expect(byTestId('agent-model')?.textContent).toBe('Claude');
    render(settings(setup({ route: 'byok-anthropic' })));
    expect(logo('agent-route')).toBe('anthropic');
    render(settings(setup({ route: 'byok-openai', modelId: 'openai/gpt-5' })));
    expect(logo('agent-route')).toBe('openai');
  });

  test('agent-program-logos', () => {
    for (const [route, program, maker] of [['claude-code', 'claude', 'anthropic'], ['antigravity', 'antigravity', 'google'], ['pi', 'pi', 'pi']] as const) {
      render(settings(onCli(route, false)));
      expect(logo('agent-route')).toBe(program);
      expect(logo('agent-model')).toBe(maker);
      render(createElement(AgentChat, { active: null, running: false, setup: onCli(route, true), notice: null, onOpenSettings: () => undefined }));
      expect(byTestId('agent-empty')?.querySelector('[data-logo][aria-hidden="true"]')?.getAttribute('data-logo')).toBe(program);
    }
  });
});

describe('route options', () => {
  test('cli-route-options', () => {
    expect(AGENT_ROUTE_LABELS['claude-code']).toBe('Claude Code');
    expect(AGENT_ROUTE_LABELS.antigravity).toBe('Antigravity');
    expect(AGENT_ROUTE_LABELS.pi).toBe('Pi');
    const groups = view.routeOptionGroups();
    expect(groups.map((group) => group.label)).toEqual([AGENT_ROUTE_GROUP_LABELS.http, AGENT_ROUTE_GROUP_LABELS.cli]);
    expect(groups[0]!.options.map((option) => option.value)).toEqual([...HTTP_MODEL_ROUTES]);
    expect(groups[1]!.options.map((option) => option.value)).toEqual([...CLI_ROUTES]);
    expect(groups[1]!.options.map((option) => option.label)).toEqual(['Claude Code', 'Antigravity', 'Pi']);

    render(settings(setup()));
    const route = byTestId('agent-route') as HTMLSelectElement;
    const optgroups = [...route.querySelectorAll('optgroup')];
    expect(optgroups.map((group) => group.label)).toEqual([AGENT_ROUTE_GROUP_LABELS.http, AGENT_ROUTE_GROUP_LABELS.cli]);
    expect([...optgroups[1]!.querySelectorAll('option')].map((option) => [option.value, option.textContent])).toEqual([
      ['claude-code', 'Claude Code'],
      ['antigravity', 'Antigravity'],
      ['pi', 'Pi'],
    ]);
    // The existing routes keep their names and order.
    expect([...optgroups[0]!.querySelectorAll('option')].map((option) => option.textContent)).toEqual(HTTP_MODEL_ROUTES.map((value) => AGENT_ROUTE_LABELS[value]));
  });
});

describe('picking a route', () => {
  test('cli-route-picks-default-model', async () => {
    for (const route of CLI_ROUTES) {
      expect(view.routeChoice(route, setup())).toEqual({ kind: 'set', route, modelId: cliModelId(route) });
      expect(view.modelForRoute(route, 'anthropic/claude-opus-5-5')).toBe(cliModelId(route));
    }
    // From a CLI route back to the gateway or a key route: that route's first catalogue model.
    expect(view.routeChoice('gateway', onCli('pi', true))).toEqual({ kind: 'set', route: 'gateway', modelId: 'anthropic/claude-sonnet-5-5' });
    expect(view.routeChoice('byok-openai', onCli('claude-code', true))).toEqual({ kind: 'set', route: 'byok-openai', modelId: 'openai/gpt-5' });

    render(settings(setup()));
    await pick(byTestId('agent-route'), 'claude-code');
    expect(calls.setModel).toHaveBeenCalledWith('claude-code', 'claude-code/default');
    await flush();

    calls.setModel.mockResolvedValueOnce(false);
    render(settings(onCli('claude-code', true)));
    await pick(byTestId('agent-route'), 'antigravity');
    expect(calls.setModel).toHaveBeenLastCalledWith('antigravity', 'antigravity/default');
    await flush();
    expect(host.textContent).toContain('That choice could not be saved.');
  });
});

describe('model labels', () => {
  test('cli-model-label', () => {
    for (const route of CLI_ROUTES) {
      expect(view.modelLabel(cliModelId(route))).toBe(AGENT_CLI_MODEL_LABELS[route]);
    }
    expect(AGENT_CLI_MODEL_LABELS['claude-code']).toBe('Claude Code default');
    // Elsewhere a CLI id is labelled the same way: AI checks' "Checked by" and the cost line.
    expect(view.modelOptionGroups(onCli('pi', true))).toEqual([{ label: null, options: [{ value: 'pi/default', label: 'Pi default' }] }]);

    render(settings(onCli('claude-code', true)));
    const model = byTestId('agent-model') as HTMLSelectElement;
    expect([...model.options].map((option) => [option.value, option.textContent])).toEqual([['claude-code/default', 'Claude Code default']]);
    expect(model.value).toBe('claude-code/default');
    const reasoning = byTestId('agent-reasoning') as HTMLSelectElement;
    expect(reasoning.disabled).toBe(true);
    expect([...reasoning.options].map((option) => option.textContent)).toEqual([AGENT_REASONING_LABELS.auto]);
    expect(byTestId('agent-reasoning-unavailable')?.textContent).toBe(AGENT_REASONING_UNAVAILABLE);
  });
});

describe('Local program section', () => {
  test('cli-account-guidance', () => {
    render(settings(onCli('claude-code', true)));
    const section = byTestId('agent-cli');
    expect(section).not.toBeNull();
    expect(section!.dataset.route).toBe('claude-code');
    const text = section!.textContent ?? '';
    expect(text).toContain(AGENT_CLI_WORDS.title);
    expect(text).toContain(AGENT_CLI_WORDS.setup['claude-code']);
    expect(AGENT_CLI_WORDS.setup['claude-code']).toMatch(/Claude subscription/);
    expect(text).toContain(AGENT_CLI_WORDS.account);
    expect(text).toContain(AGENT_CLI_WORDS.trust);
    expect(text).toContain(AGENT_CLI_WORDS.retention);
    // No key, keychain or ChatGPT UI on a CLI route.
    expect(allByTestId('agent-key')).toEqual([]);
    expect(byTestId('agent-protection')).toBeNull();
    expect(byTestId('agent-chatgpt')).toBeNull();
    expect(host.querySelector('input[type="password"]')).toBeNull();

    render(settings(onCli('antigravity', false)));
    expect(byTestId('agent-cli')!.textContent).toContain(AGENT_CLI_WORDS.setup.antigravity);
    expect(AGENT_CLI_WORDS.setup.antigravity).toMatch(/own tools.*approval/i);
    expect(byTestId('agent-cli')!.textContent).not.toContain(AGENT_CLI_WORDS.setup['claude-code']);
  });

  test('cli-detection-wording', () => {
    expect(AGENT_CLI_WORDS.found).not.toContain('the reply will say so');
    for (const route of CLI_ROUTES) {
      const exe = CLI_EXECUTABLES[route];
      expect(view.cliProgramLine(route, true)).toBe(`${exe} ${AGENT_CLI_WORDS.found}`);
      expect(view.cliProgramLine(route, false)).toBe(`${exe} ${AGENT_CLI_WORDS.missing}`);
    }
    // Never claims a sign-in was checked.
    for (const line of [AGENT_CLI_WORDS.found, AGENT_CLI_WORDS.missing]) expect(line).not.toMatch(/\bsigned in\.|\bverified\b|\bconnected\b/i);

    render(settings(onCli('pi', true)));
    const status = byTestId('agent-cli-status')!;
    expect(status.dataset.found).toBe('true');
    expect(status.textContent).toContain('pi');
    expect(status.textContent).toContain(AGENT_CLI_WORDS.found);
    render(settings(onCli('claude-code', false)));
    expect(byTestId('agent-cli-status')!.dataset.found).toBe('false');
    expect(byTestId('agent-cli-status')!.textContent).toContain('claude');
    expect(byTestId('agent-cli-status')!.textContent).toContain(AGENT_CLI_WORDS.missing);
  });
});

describe('the empty chat', () => {
  const chat = (s: ReturnType<typeof setup>) => createElement(AgentChat, { active: null, running: false, setup: s, notice: null, onOpenSettings: () => undefined });

  test('cli-setup-checklist', () => {
    const items = view.setupChecklist(onCli('antigravity', false));
    expect(items.map((item) => item.id)).toEqual(['route', 'model', 'program', 'isolation']);
    expect(items.find((item) => item.id === 'route')!.value).toBe('Antigravity');
    expect(items.find((item) => item.id === 'model')).toMatchObject({ value: 'Antigravity default', ok: true });
    expect(items.find((item) => item.id === 'program')).toEqual({ id: 'program', label: AGENT_CLI_WORDS.checklistLabel, value: `agy ${AGENT_CLI_WORDS.missing}`, ok: false });

    render(chat(onCli('antigravity', false)));
    expect(byTestId('agent-setup-hint')!.textContent).toContain(AGENT_SETUP_WORDS.title);
    expect(allByTestId('agent-check').map((item) => item.dataset.check)).toEqual(['route', 'model', 'program']);
    expect(host.textContent).not.toContain('Key storage');
    expect(host.textContent).not.toContain(CHATGPT_UI.routeLabel);

    render(chat(onCli('antigravity', true)));
    expect(byTestId('agent-setup-hint')).toBeNull();
    expect(byTestId('agent-empty')).not.toBeNull();
  });
});

describe('AI checks', () => {
  test('cli-ai-checks-unavailable', () => {
    expect(costNote({ route: 'claude-code', modelId: 'claude-code/default' })).toBe(AGENT_CLI_WORDS.aiChecks);
    expect(costNote({ route: 'gateway', modelId: 'anthropic/claude-sonnet-5-5' })).toBe(AI_CHECKS_COPY.cost.replace('{model}', 'Claude Sonnet 5.5').replace('{route}', AGENT_ROUTE_LABELS.gateway));

    const state: AiChecksState = {
      mode: 'automatic',
      tabId: 1,
      url: 'https://example.com/',
      version: 1,
      model: { route: 'pi', modelId: 'pi/default' },
      check: { status: 'unavailable', reason: 'no-model' },
    };
    const onCliRoute = aiChecksCardView(state, state.url, null);
    expect(onCliRoute).toMatchObject({ kind: 'unavailable', reason: 'no-model', message: AGENT_CLI_WORDS.aiChecks });
    // Another route keeps the existing reason.
    expect(aiChecksCardView({ ...state, model: { route: 'gateway', modelId: 'openai/gpt-5' } }, state.url, null)).toMatchObject({ message: AI_CHECKS_COPY.reasons['no-model'] });
    expect(aiChecksCardView({ ...state, model: null }, state.url, null)).toMatchObject({ message: AI_CHECKS_COPY.reasons['no-model'] });
  });
});

describe('switching routes', () => {
  test('cli-route-switching', () => {
    render(settings(setup({ route: 'gateway' })));
    expect(byTestId('agent-cli')).toBeNull();
    expect(byTestId('agent-chatgpt')).toBeNull();

    render(settings(onCli('pi', true)));
    expect(allByTestId('agent-key')).toEqual([]);
    expect(byTestId('agent-cli')!.dataset.route).toBe('pi');
    expect((byTestId('agent-route') as HTMLSelectElement).value).toBe('pi');

    render(settings(setup({ route: 'chatgpt', modelId: 'chatgpt/gpt-5.5', allowedModels: ['chatgpt/gpt-5.5'], chatgpt: { account: { state: 'signed-out', acknowledged: false }, models: [{ id: 'chatgpt/gpt-5.5', label: 'GPT-5.5' }] } })));
    expect(byTestId('agent-cli')).toBeNull();
    expect(byTestId('agent-chatgpt')).not.toBeNull();
    expect(host.textContent).toContain(CHATGPT_UI.routeLabel);
    expect(allByTestId('agent-key')).toEqual([]);

    // The Keys page is every route's: its three fields and what protects them.
    for (const s of [setup({ route: 'gateway' }), onCli('pi', true)]) {
      render(settings(s, 'keys'));
      expect(allByTestId('agent-key').length).toBe(3);
      expect(byTestId('agent-protection')).not.toBeNull();
    }
  });
});
