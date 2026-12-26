// @vitest-environment jsdom
// specs/desktop-performance.feature.md — agent-first-render-classes
import { act, createElement, Fragment } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { MAX_STORED_CHATS } from '@app/specs/agent-data.spec';
import { AGENT_CHAT_TEST_IDS, AGENT_POLISH_TEST_IDS } from '@app/specs/agent-panel.spec';
import { setup, SKILLS } from './agent-fixtures';
import * as menus from '../components/agent/AgentMenus';
import { AgentComposer } from '../components/agent/AgentComposer';
import { AgentChat } from '../components/agent/AgentChat';
import { AgentChatList } from '../components/agent/AgentChatList';
import { AgentSkills } from '../components/agent/AgentSkills';
import { Button } from '../components/ui/button';
import * as dropdown from '../components/ui/dropdown-menu';
import { cn } from '../lib/cn';

vi.mock('../agent-actions', () => ({ agentActions: {} }));
vi.mock('../ipc', () => ({ actions: {} }));
const merge = vi.hoisted(() => vi.fn<(classes: string) => string>());
vi.mock('tailwind-merge', async (importOriginal) => {
  const library = await importOriginal<typeof import('tailwind-merge')>();
  return {
    extendTailwindMerge: (...args: Parameters<typeof library.extendTailwindMerge>) =>
      merge.mockImplementation(library.extendTailwindMerge(...args)),
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test.each([false, true])('agent-first-render-classes with setup ready %s', (ready) => {
  const host = document.createElement('div');
  const root = createRoot(host);
  const state = setup({ ready });
  merge.mockClear();
  try {
    act(() => root.render(createElement(Fragment, null,
      createElement(AgentChat, { active: null, running: false, setup: state, onOpenSettings: () => undefined }),
      createElement(AgentComposer, {
        setup: state, skills: SKILLS, inputRef: { current: null }, chatId: null,
        running: false, stopChatId: null, menus: null,
      }),
    )));
    expect(host.querySelector(`[data-testid="${ready ? AGENT_CHAT_TEST_IDS.starter : 'agent-setup-hint'}"]`)).not.toBeNull();
    expect(host.querySelectorAll('[aria-haspopup]')).toHaveLength(3);
    expect(merge).not.toHaveBeenCalled();
    for (const el of host.querySelectorAll<HTMLElement>('[class*="tw:"]')) {
      const classes = el.getAttribute('class')!;
      expect(cn(classes)).toBe(classes);
    }
    act(() => root.render(createElement(Button, { size: 'sm', className: 'tw:px-1 tw:gap-2' })));
    const classes = [...host.querySelector('button')!.classList];
    expect(classes).toContain('tw:px-1');
    expect(classes).toContain('tw:gap-2');
    expect(classes).not.toContain('tw:px-3');
    expect(classes).not.toContain('tw:gap-1.5');
  } finally {
    act(() => root.unmount());
  }
});

// specs/desktop-performance.feature.md — agent-more-menu-classes
test.each([AGENT_POLISH_TEST_IDS.skillsMore, AGENT_POLISH_TEST_IDS.chatMore])('agent-more-menu-classes for %s', async (trigger) => {
  vi.useFakeTimers();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const skills = trigger === AGENT_POLISH_TEST_IDS.skillsMore;
  try {
    merge.mockClear();
    act(() => root.render(skills ? createElement(AgentSkills, { skills: SKILLS }) : createElement(AgentChatList, {
      chats: [{ id: '00000000-0000-4000-8000-000000000001', title: 'Audit', tabId: 1, updatedAt: 1, running: false, archived: false }],
      activeId: null, onSelected: () => undefined, onOpenRetention: () => undefined, chatRetention: '30d',
    })));
    const button = host.querySelector<HTMLButtonElement>(`[data-testid="${trigger}"]`)!;
    expect(button.getAttribute('aria-label')).toBeTruthy();
    expect(button.classList.contains('tw:focus-visible:outline-2')).toBe(true);
    expect(button.classList.contains('tw:shrink-0')).toBe(true);
    act(() => button.click());
    await act(async () => vi.advanceTimersByTime(50));
    const popup = document.querySelector('[data-slot="dropdown-menu-content"]')!;
    expect(popup.classList.contains('tw:w-44')).toBe(true);
    if (!skills) expect(popup.querySelector('[data-testid="agent-chat-delete"]')!.classList.contains('tw:text-danger-ink')).toBe(true);
    expect(merge).not.toHaveBeenCalled();
    for (const el of [button, popup, ...popup.querySelectorAll('[class*="tw:"]')]) {
      const classes = el.getAttribute('class')!;
      expect(cn(classes)).toBe(classes);
    }
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  }
});

// specs/desktop-performance.feature.md — agent-more-menu-on-demand
test('agent-more-menu-on-demand mounts only the requested menu in a full Chats View', async () => {
  const draw = vi.spyOn(dropdown, 'DropdownMenu');
  const chats = Array.from({ length: MAX_STORED_CHATS }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, title: `Sample ${i}`, tabId: 1,
    updatedAt: MAX_STORED_CHATS - i, running: false, archived: false,
  }));
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    act(() => root.render(createElement(AgentChatList, {
      chats, activeId: null, onSelected: () => undefined, onOpenRetention: () => undefined, chatRetention: '30d',
    })));
    const buttons = host.querySelectorAll<HTMLButtonElement>('[aria-haspopup="menu"]');
    expect(buttons).toHaveLength(MAX_STORED_CHATS);
    expect(new Set([...buttons].map((button) => button.getAttribute('aria-label'))).size).toBe(MAX_STORED_CHATS);
    expect(draw).not.toHaveBeenCalled();
    const button = buttons[17]!;
    await act(async () => button.click());
    expect(draw).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('[role="menu"]')).toHaveLength(1);
    expect(button.getAttribute('aria-controls')).toBe(document.querySelector('[role="menu"]')!.id);
    expect(host.querySelectorAll('[aria-haspopup="menu"][aria-expanded="true"]')).toHaveLength(1);
    expect(button.isConnected).toBe(true);
  } finally {
    act(() => root.unmount());
    host.remove();
    draw.mockRestore();
  }
});

// specs/desktop-performance.feature.md — agent-first-popup-classes
test.each([
  [AGENT_CHAT_TEST_IDS.modelMenu, AGENT_CHAT_TEST_IDS.modelOption],
  [AGENT_CHAT_TEST_IDS.effortMenu, AGENT_CHAT_TEST_IDS.effortOption],
  ['agent-skill-picker', AGENT_CHAT_TEST_IDS.skillOption],
] as const)('agent-first-popup-classes for %s', async (trigger, option) => {
  vi.useFakeTimers();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    act(() => root.render(createElement(AgentComposer, {
      setup: setup({ ready: true }), skills: SKILLS, inputRef: { current: null }, chatId: null,
      running: false, stopChatId: null, menus,
    })));
    const button = host.querySelector<HTMLButtonElement>(`[data-testid="${trigger}"]`)!;
    merge.mockClear();
    act(() => button.click());
    await act(async () => vi.advanceTimersByTime(50));
    const choice = document.querySelector(`[data-testid="${option}"]`);
    expect(choice).not.toBeNull();
    expect(merge).not.toHaveBeenCalled();
    const popup = choice!.closest('[data-slot="dropdown-menu-content"], [data-slot="popover-content"]')!;
    for (const el of [popup, ...popup.querySelectorAll('[class*="tw:"]')]) {
      const classes = el.getAttribute('class')!;
      expect(cn(classes)).toBe(classes);
    }
  } finally {
    act(() => root.unmount());
    host.remove();
    vi.useRealTimers();
  }
});
