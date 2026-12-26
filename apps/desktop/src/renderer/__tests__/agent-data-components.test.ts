// @vitest-environment jsdom
// Spec: specs/agent-data.spec.ts (AGENT_GRANTS_EXPLAINER, AGENT_GRANTS_REVOKE_ALL_CONFIRM, CHAT_RETENTION_HINTS,
// CHAT_EXPORT_MESSAGES, SKILL_BUILTIN_LABEL, SKILL_USER_LABEL, SKILL_DUPLICATE_LABEL, AGENT_SAVE_SKILL_MESSAGES,
// SKILL_FILE_WORDS, SKILL_IMPORT_MESSAGES, SKILL_EXPORT_MESSAGES, SKILL_IMPORT_CONFLICT_MESSAGES, AgentSkillImportPreview)
// Phase 11 Task 8: CHAT_HISTORY_WORDS, CHAT_SEARCH_DEBOUNCE_MS
// Acceptance: specs/agent-data.feature.md (Panel, Skills library, Import and export, Chat history)
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { AGENT_TOOLS } from '@app/specs/agent-tools.spec';
import { SKILL_USER_GROUP_LABEL, SKILL_WARNINGS } from '@app/specs/skills.spec';
import {
  AGENT_GRANTS_EMPTY,
  AGENT_GRANTS_EXPLAINER,
  AGENT_SAVE_SKILL_MESSAGES,
  CHAT_EXPORT_MESSAGES,
  CHAT_HISTORY_WORDS,
  CHAT_RETENTION_HINTS,
  CHAT_SEARCH_DEBOUNCE_MS,
  SKILL_BUILTIN_LABEL,
  SKILL_DUPLICATE_LABEL,
  SKILL_EXPORT_MESSAGES,
  SKILL_FILE_WORDS,
  SKILL_IMPORT_CONFLICT_MESSAGES,
  SKILL_IMPORT_MESSAGES,
  SKILL_LIBRARY_WORDS,
  SKILL_USER_LABEL,
  type AgentSkillImportPreviewResult,
} from '@app/specs/agent-data.spec';
import { AGENT_ASK_TABLE, AGENT_CHAT_LIST_WORDS, AGENT_POLISH_TEST_IDS, AGENT_SKILL_JOBS } from '@app/specs/agent-panel.spec';
import { setup, SKILLS } from './agent-fixtures';

const DETAIL = {
  id: 'audit-this-page-copy',
  name: 'Audit this page (copy)',
  description: 'Summarise the audit.',
  allowedTools: ['page_audit', 'page_data'],
  instructions: 'Audit {{pageUrl}}. Note: {{userNote}}',
  inputs: [{ slot: 'userNote', label: 'Focus on', placeholder: null }],
  version: 1,
  builtin: false,
};

const calls = vi.hoisted(() => ({
  listGrants: vi.fn(async () => [{ tool: 'click', label: 'Click something on this page', origin: 'https://shop.example.com', createdAt: 5 }] as unknown[]),
  revokeGrant: vi.fn(async (..._args: unknown[]) => true),
  revokeAllGrants: vi.fn(async () => true),
  setReadToolsAllowed: vi.fn(async (..._args: unknown[]) => true),
  setChatRetention: vi.fn(async (..._args: unknown[]) => 'saved' as 'saved' | 'cancelled' | 'failed'),
  deleteAllChats: vi.fn(async () => 'deleted' as const),
  exportChat: vi.fn(async (..._args: unknown[]) => 'saved' as 'saved' | 'cancelled' | 'failed'),
  skillDetail: vi.fn(async (..._args: unknown[]) => null as unknown),
  saveSkill: vi.fn(async (..._args: unknown[]) => ({ result: 'saved', id: 'x' }) as unknown),
  deleteSkill: vi.fn(async (..._args: unknown[]) => true),
  duplicateSkill: vi.fn(async (..._args: unknown[]) => ({ result: 'saved', id: 'audit-this-page-copy' }) as unknown),
  setSkillEnabled: vi.fn(async (..._args: unknown[]) => true),
  exportSkills: vi.fn(async (..._args: unknown[]) => 'saved' as string),
  previewSkillImport: vi.fn(async () => ({ result: 'cancelled' }) as unknown),
  importSkills: vi.fn(async (..._args: unknown[]) => ({ result: 'imported', count: 1 }) as unknown),
  cancelSkillImport: vi.fn(async (..._args: unknown[]) => true),
  selectChat: vi.fn(async () => true),
  deleteChat: vi.fn(async () => true),
  listChats: vi.fn(async (..._args: unknown[]) => [] as unknown[]),
  renameChat: vi.fn(async (..._args: unknown[]) => true),
  archiveChat: vi.fn(async (..._args: unknown[]) => true),
  setModel: vi.fn(async () => true),
  setKey: vi.fn(async () => 'stored' as const),
  clearKey: vi.fn(async () => true),
}));
vi.mock('../agent-actions', () => ({ agentActions: calls }));

const { AgentGrants } = await import('../components/agent/AgentGrants');
const { AgentSkills } = await import('../components/agent/AgentSkills');
const { AgentSettings } = await import('../components/agent/AgentSettings');
const { AgentChatList } = await import('../components/agent/AgentChatList');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const render = (element: ReturnType<typeof createElement>) => act(() => root.render(element));
const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const allByTestId = (id: string) => [...host.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`)];
const click = (el: HTMLElement | null) => act(() => el!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
const flush = () => act(async () => undefined);
// A row's menu and the skills menu portal to the document's body (Base UI).
const inMenu = (id: string) => document.querySelector<HTMLElement>(`[role="menu"] [data-testid="${id}"]`);
const pickFromMenu = async (trigger: HTMLElement | null, id: string) => {
  click(trigger);
  await flush();
  click(inMenu(id));
  await flush();
};
const chatMenu = (id: string) => pickFromMenu(byTestId(AGENT_POLISH_TEST_IDS.chatMore), id);
const skillsMenu = (id: string) => pickFromMenu(byTestId(AGENT_POLISH_TEST_IDS.skillsMore), id);
/** Opens a skill's row by its name: its badge, its text and its actions show. */
const openSkill = async (id: string) => {
  click(host.querySelector(`[data-skill-id="${id}"] [data-testid="${AGENT_POLISH_TEST_IDS.skillOpen}"]`));
  await flush();
};
/** Types into a React-controlled field. */
const type = (el: HTMLElement | null, value: string) =>
  act(() => {
    const field = el as HTMLInputElement | HTMLTextAreaElement;
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!;
    setter.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });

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

describe('agent data components', () => {
  test('grants-page-lists-revokes-and-confirms', async () => {
    render(createElement(AgentGrants, { grantsVersion: 1, readToolsAllowed: true }));
    await flush();
    expect(byTestId('agent-grants-explainer')!.textContent).toBe(AGENT_GRANTS_EXPLAINER);
    const grant = byTestId('agent-grant')!;
    expect(grant.dataset['origin']).toBe('https://shop.example.com');
    expect(byTestId('agent-grant-label')!.textContent).toContain('Click something on this page');
    click(byTestId('agent-grant-revoke'));
    await flush();
    expect(calls.revokeGrant).toHaveBeenCalledWith('click', 'https://shop.example.com');
    // Revoke all asks first, in the panel; Cancel asks nothing of main.
    click(byTestId('agent-grants-revoke-all'));
    expect(byTestId('agent-grants-confirm')).not.toBeNull();
    click(byTestId('agent-grants-confirm-no'));
    expect(calls.revokeAllGrants).not.toHaveBeenCalled();
    click(byTestId('agent-grants-revoke-all'));
    click(byTestId('agent-grants-confirm-yes'));
    await flush();
    expect(calls.revokeAllGrants).toHaveBeenCalledOnce();
    // The read tools' switch.
    click(byTestId('agent-read-tools'));
    await flush();
    expect(calls.setReadToolsAllowed).toHaveBeenCalledWith(false);
    // A new grants version reads the list again; an empty list says so.
    calls.listGrants.mockResolvedValueOnce([]);
    render(createElement(AgentGrants, { grantsVersion: 2, readToolsAllowed: true }));
    await flush();
    expect(calls.listGrants).toHaveBeenCalledTimes(2);
    expect(byTestId('agent-grants-empty')!.textContent).toBe(AGENT_GRANTS_EMPTY);
  });

  test('grants-page-lists-revokes-and-confirms: a list that empties takes the question with it', async () => {
    const show = async (grantsVersion: number) => {
      render(createElement(AgentGrants, { grantsVersion, readToolsAllowed: true }));
      await flush();
    };
    await show(1);
    click(byTestId('agent-grants-revoke-all'));
    expect(byTestId('agent-grants-confirm')).not.toBeNull();
    calls.listGrants.mockResolvedValueOnce([]);
    await show(2);
    expect(byTestId('agent-grants-confirm')).toBeNull();
    // The next grant asks nothing by itself.
    await show(3);
    expect(byTestId('agent-grant')).not.toBeNull();
    expect(byTestId('agent-grants-confirm')).toBeNull();
    expect(byTestId('agent-grants-revoke-all')).not.toBeNull();
  });

  test('grants-page-answers-will-it-ask', async () => {
    calls.listGrants.mockResolvedValueOnce([
      { tool: 'click', label: 'Click something on this page', origin: 'https://shop.example.com', createdAt: 5 },
      { tool: 'navigate', label: 'Open a web address in this tab', origin: 'https://shop.example.com', createdAt: 5 },
      { tool: 'navigate', label: 'Open a web address in this tab', origin: 'https://blog.example.com', createdAt: 9 },
    ]);
    render(createElement(AgentGrants, { grantsVersion: 1, readToolsAllowed: true }));
    await flush();
    const table = byTestId(AGENT_POLISH_TEST_IDS.askTable)!;
    expect(table.tagName).toBe('UL');
    expect(byTestId('agent-read-tools')!.getAttribute('role')).toBe('switch');
    for (const row of [AGENT_ASK_TABLE.acting, AGENT_ASK_TABLE.running]) expect([...table.children].map((el) => el.textContent)).toContain(`${row.label}${row.help}${row.answer}`);
    // An address once, its permissions under it, each with its own Revoke.
    const sites = allByTestId(AGENT_POLISH_TEST_IDS.grantSite);
    expect(sites.map((site) => [site.dataset['origin'], site.querySelectorAll('[data-testid="agent-grant"]').length])).toEqual([
      ['https://shop.example.com', 2],
      ['https://blog.example.com', 1],
    ]);
    expect(allByTestId('agent-grant-origin').map((el) => el.textContent)).toEqual(['https://shop.example.com', 'https://blog.example.com']);
    click(sites[0]!.querySelectorAll<HTMLElement>('[data-testid="agent-grant-revoke"]')[1]!);
    await flush();
    expect(calls.revokeGrant).toHaveBeenLastCalledWith('navigate', 'https://shop.example.com');
  });

  test('grants-page-origin-is-text', async () => {
    calls.listGrants.mockResolvedValueOnce([{ tool: 'navigate', label: '<b>x</b>', origin: 'https://<img src=x>.example', createdAt: 1 }]);
    render(createElement(AgentGrants, { grantsVersion: 1, readToolsAllowed: false }));
    await flush();
    expect(byTestId('agent-grant-origin')!.textContent).toBe('https://<img src=x>.example');
    expect(host.querySelector('img, b')).toBeNull();
    expect((byTestId('agent-read-tools') as HTMLInputElement).checked).toBe(false);
  });

  test('settings-retention-and-delete-all', async () => {
    const onOpen = vi.fn();
    const settingsPage = (page: 'settings' | 'history') => createElement(AgentSettings, { page, setup: setup(), skills: SKILLS, grantsCount: 2, readToolsAllowed: true, chatRetention: '7d', onOpen });
    render(settingsPage('history'));
    const select = byTestId('agent-retention') as HTMLSelectElement;
    expect(select.value).toBe('7d');
    expect(byTestId('agent-retention-hint')!.textContent).toContain(CHAT_RETENTION_HINTS['7d']);
    act(() => {
      select.value = 'off';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();
    expect(calls.setChatRetention).toHaveBeenCalledWith('off');
    // Kept in main's dialog: the select shows main's setting, with nothing to say; a failure says so.
    calls.setChatRetention.mockResolvedValueOnce('cancelled');
    act(() => {
      select.value = '7d';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();
    expect(select.value).toBe('7d');
    expect(byTestId('agent-chat-history-message')).toBeNull();
    calls.setChatRetention.mockResolvedValueOnce('failed');
    act(() => {
      select.value = 'forever';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await flush();
    expect(byTestId('agent-chat-history-message')!.textContent).toBe('That choice could not be saved.');
    click(byTestId('agent-delete-all-chats'));
    await flush();
    expect(calls.deleteAllChats).toHaveBeenCalledOnce();
    expect(byTestId('agent-chat-history-message')!.textContent).toBe('Every chat was deleted.');
    // The first page: a row per page, with its current value.
    render(settingsPage('settings'));
    expect(byTestId('agent-open-grants')!.textContent).toBe('Site grants2');
    expect(byTestId('agent-open-skills')!.textContent).toBe('Skills3 on');
    const pages = ['grants', 'skills', 'mcp', 'keys', 'history', 'process'];
    for (const page of pages) click(byTestId(`agent-open-${page}`));
    expect(onOpen.mock.calls).toEqual(pages.map((page) => [page]));
  });

  test('chat-list-exports', async () => {
    const chats = [{ id: '00000000-0000-4000-8000-000000000001', title: 'First', tabId: null, updatedAt: 1, running: false, archived: false }];
    render(createElement(AgentChatList, { chats, activeId: null, onSelected: () => undefined, onOpenRetention: () => undefined, chatRetention: 'off' }));
    expect(byTestId('agent-chats-hint')!.textContent).toBe(CHAT_RETENTION_HINTS.off);
    await chatMenu('agent-chat-export-toggle');
    // The menu is gone and focus is on the first format.
    expect(document.activeElement).toBe(byTestId('agent-export-markdown'));
    click(byTestId('agent-export-markdown'));
    await flush();
    expect(calls.exportChat).toHaveBeenLastCalledWith(chats[0]!.id, 'markdown');
    expect(byTestId('agent-export-message')!.textContent).toBe(CHAT_EXPORT_MESSAGES.saved);
    calls.exportChat.mockResolvedValueOnce('cancelled');
    click(byTestId('agent-export-json'));
    await flush();
    expect(calls.exportChat).toHaveBeenLastCalledWith(chats[0]!.id, 'json');
    expect(byTestId('agent-export-message')!.textContent).toBe(CHAT_EXPORT_MESSAGES.cancelled);
    render(createElement(AgentChatList, { chats: [], activeId: null, onSelected: () => undefined, onOpenRetention: () => undefined, chatRetention: '30d' }));
    expect(byTestId('agent-chats-empty')).not.toBeNull();
    expect(byTestId('agent-chats-hint')!.textContent).toBe(CHAT_RETENTION_HINTS['30d']);
  });

  // specs/desktop-performance.feature.md — chat-list-work
  test('chat-list-work reads each title once and keeps the More buttons available', async () => {
    const title = vi.fn((i: number) => `Conversation ${i}`);
    const chats = Array.from({ length: 50 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      get title() { return title(i); },
      tabId: null, updatedAt: 1000 - i, running: false, archived: false,
    }));
    render(createElement(AgentChatList, { chats, activeId: null, onSelected: () => undefined, onOpenRetention: () => undefined, chatRetention: '30d' }));
    expect.soft(title.mock.calls).toHaveLength(50);
    const buttons = allByTestId(AGENT_POLISH_TEST_IDS.chatMore);
    expect(buttons).toHaveLength(50);
    expect(buttons.every((button) => button.querySelectorAll('svg[aria-hidden="true"] path').length === 1)).toBe(true);
    expect(inMenu('agent-chat-rename')).toBeNull();
    expect(buttons[49]!.getAttribute('aria-label')).toContain('Conversation 49');
    click(buttons[49]!);
    await flush();
    expect(inMenu('agent-chat-rename')?.textContent).toBe(AGENT_CHAT_LIST_WORDS.rename);
    expect(title.mock.calls).toHaveLength(50);
  });

  // specs/desktop-performance.feature.md — chat-list-time-formatters
  test('chat-list-time-formatters reuse a style and follow the local day on a new render', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 31, 23, 59));
    const chats = Array.from({ length: 50 }, (_, i) => ({
      id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      title: `Conversation ${i}`, tabId: null, updatedAt: Date.now() - i * 60_000, running: false, archived: false,
    }));
    const draw = () => render(createElement(AgentChatList, { chats, activeId: null, onSelected: () => undefined, onOpenRetention: () => undefined, chatRetention: '30d' }));
    const labels = () => allByTestId(AGENT_POLISH_TEST_IDS.chatTime).map((el) => el.textContent);
    const clocks = chats.map(({ updatedAt }) => new Date(updatedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }));
    const dates = chats.map(({ updatedAt }) => new Date(updatedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }));
    const perRow = vi.spyOn(Date.prototype, 'toLocaleTimeString');
    const formats = vi.spyOn(Intl, 'DateTimeFormat');
    try {
      draw();
      expect(labels()).toEqual(clocks);
      expect(perRow).not.toHaveBeenCalled();
      expect(formats).toHaveBeenCalledTimes(1);
      vi.setSystemTime(new Date(2027, 0, 1, 0, 1));
      draw();
      expect(labels()).toEqual(clocks);
      vi.setSystemTime(new Date(2027, 0, 2, 0, 1));
      draw();
      expect(labels()).toEqual(dates);
      expect(formats).toHaveBeenCalledTimes(3);
    } finally {
      formats.mockRestore();
      perRow.mockRestore();
      vi.useRealTimers();
    }
  });

  test('chat-list-days-and-menus', async () => {
    const now = new Date();
    const at = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, 0, 5).getTime();
    const chats = ['Open one', 'Same day', 'Day before', 'Older'].map((title, index) => ({ id: `00000000-0000-4000-8000-00000000000${index + 1}`, title, tabId: null, updatedAt: at([0, 0, 1, 40][index]!), running: false, archived: false }));
    const onOpenRetention = vi.fn();
    render(createElement(AgentChatList, { chats, activeId: chats[0]!.id, onSelected: () => undefined, onOpenRetention, chatRetention: '30d' }));
    expect(allByTestId(AGENT_POLISH_TEST_IDS.day).map((el) => [el.textContent, el.parentElement!.querySelectorAll('li').length])).toEqual([
      ['Today', 2],
      ['Yesterday', 1],
      ['Earlier', 1],
    ]);
    // The open chat says so and has its actions in words; every other row has its time and one menu.
    const within = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    const rows = allByTestId('agent-chat-item');
    const actions = ['agent-chat-rename', 'agent-chat-archive', 'agent-chat-export-toggle', 'agent-chat-delete'];
    const words = [AGENT_CHAT_LIST_WORDS.rename, AGENT_CHAT_LIST_WORDS.archive, AGENT_CHAT_LIST_WORDS.export, AGENT_CHAT_LIST_WORDS.delete];
    expect(rows[0]!.textContent).toContain(AGENT_CHAT_LIST_WORDS.openNow);
    expect(within(rows[0]!, AGENT_POLISH_TEST_IDS.chatMore)).toBeNull();
    expect(actions.map((id) => within(rows[0]!, id)!.textContent)).toEqual(words);
    for (const row of rows.slice(1)) {
      expect(within(row, AGENT_POLISH_TEST_IDS.chatTime)!.textContent).not.toBe('');
      expect(within(row, AGENT_POLISH_TEST_IDS.chatMore)!.getAttribute('aria-label')).toContain(within(row, 'agent-chat-title')!.textContent);
    }
    click(within(rows[1]!, AGENT_POLISH_TEST_IDS.chatMore));
    await flush();
    expect(actions.map((id) => inMenu(id)!.textContent)).toEqual(words);
    click(inMenu('agent-chat-delete'));
    await flush();
    expect(calls.deleteChat).toHaveBeenLastCalledWith(chats[1]!.id);
    click(byTestId(AGENT_POLISH_TEST_IDS.changeRetention));
    expect(onOpenRetention).toHaveBeenCalledOnce();
  });

  test('chat-list-search-rename-archive', async () => {
    const A = '00000000-0000-4000-8000-00000000000a';
    const B = '00000000-0000-4000-8000-00000000000b';
    const chats = [
      { id: A, title: 'First', tabId: 1, updatedAt: 2, running: false, archived: false },
      { id: B, title: '<b>Old</b>', tabId: null, updatedAt: 1, running: false, archived: true },
    ];
    render(createElement(AgentChatList, { chats, activeId: null, onSelected: () => undefined, onOpenRetention: () => undefined, chatRetention: '30d' }));
    const titles = () => allByTestId('agent-chat-title').map((el) => el.textContent);
    // Active first: the archived chat is hidden.
    expect(byTestId('agent-chats-filter-active')!.getAttribute('aria-pressed')).toBe('true');
    expect(titles()).toEqual(['First']);
    await chatMenu('agent-chat-archive');
    expect(calls.archiveChat).toHaveBeenLastCalledWith(A, true);
    // Archived: its title is text (never markup), and it can be brought back.
    click(byTestId('agent-chats-filter-archived'));
    expect(byTestId('agent-chats-filter-archived')!.getAttribute('aria-pressed')).toBe('true');
    expect(titles()).toEqual(['<b>Old</b>']);
    expect(host.querySelector('[data-testid="agent-chat-title"] b')).toBeNull();
    click(byTestId(AGENT_POLISH_TEST_IDS.chatMore));
    await flush();
    expect(inMenu('agent-chat-archive')!.textContent).toBe(AGENT_CHAT_LIST_WORDS.unarchive);
    click(inMenu('agent-chat-archive'));
    await flush();
    expect(calls.archiveChat).toHaveBeenLastCalledWith(B, false);
    click(byTestId('agent-chats-filter-active'));

    // Rename inline: Escape cancels, a refused title says so, Enter saves.
    const key = (el: HTMLElement | null, name: string) => act(() => el!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })));
    await chatMenu('agent-chat-rename');
    const field = () => byTestId('agent-chat-rename-input') as HTMLInputElement | null;
    expect(field()!.value).toBe('First');
    expect(document.activeElement).toBe(field());
    key(field(), 'Escape');
    expect(field()).toBeNull();
    await chatMenu('agent-chat-rename');
    type(field(), '   ');
    key(field(), 'Enter');
    expect(byTestId('agent-chat-rename-message')!.textContent).toBe(CHAT_HISTORY_WORDS.renameFailed);
    type(field(), ' Mine ');
    key(field(), 'Enter');
    await flush();
    expect(calls.renameChat).toHaveBeenCalledOnce();
    expect(calls.renameChat).toHaveBeenLastCalledWith(A, ' Mine ');
    expect(field()).toBeNull();

    // Search: main answers after the pause, with a snippet; the match is marked, as text.
    calls.listChats.mockResolvedValueOnce([{ ...chats[0], match: { snippet: 'The <i>oolong</i> is fresh.', start: 4, length: 13 } }]);
    type(byTestId('agent-chats-search'), 'oolong');
    expect(calls.listChats).not.toHaveBeenCalled();
    await act(async () => vi.waitFor(() => expect(calls.listChats).toHaveBeenCalledWith('active', 'oolong')));
    await flush();
    expect(titles()).toEqual(['First']);
    expect(byTestId('agent-chat-snippet')!.textContent).toBe('The <i>oolong</i> is fresh.');
    expect(host.querySelector('[data-testid="agent-chat-snippet"] mark')!.textContent).toBe('<i>oolong</i>');
    expect(host.querySelector('[data-testid="agent-chat-snippet"] i')).toBeNull();
    // No hit: said so.
    calls.listChats.mockResolvedValueOnce([]);
    type(byTestId('agent-chats-search'), 'nothing');
    await act(async () => vi.waitFor(() => expect(calls.listChats).toHaveBeenLastCalledWith('active', 'nothing')));
    await flush();
    expect(titles()).toEqual([]);
    expect(byTestId('agent-chats-no-match')!.textContent).toBe(CHAT_HISTORY_WORDS.noMatch);
    // Cleared: the list again, and no search scheduled or sent.
    const asked = calls.listChats.mock.calls.length;
    vi.useFakeTimers();
    try {
      type(byTestId('agent-chats-search'), '');
      expect(titles()).toEqual(['First']);
      expect(vi.getTimerCount()).toBe(0);
      act(() => vi.advanceTimersByTime(2 * CHAT_SEARCH_DEBOUNCE_MS));
      expect(calls.listChats.mock.calls.length).toBe(asked);
    } finally {
      vi.useRealTimers();
    }
  });

  test('chat-list-late-rename-answer', async () => {
    const chats = ['A', 'B'].map((name, i) => ({ id: `00000000-0000-4000-8000-00000000000${i}`, title: name, tabId: 1, updatedAt: 2 - i, running: false, archived: false }));
    const [A, B] = chats.map((chat) => chat.id) as [string, string];
    render(createElement(AgentChatList, { chats, activeId: null, onSelected: () => undefined, onOpenRetention: () => undefined, chatRetention: '30d' }));
    const field = () => byTestId('agent-chat-rename-input') as HTMLInputElement | null;
    const rename = (index: number) => pickFromMenu(allByTestId(AGENT_POLISH_TEST_IDS.chatMore)[index]!, 'agent-chat-rename');
    const key = (name: string) => act(() => field()!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })));
    const answers: ((ok: boolean) => void)[] = [];
    calls.renameChat.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const answer = (index: number, ok = true) => act(async () => answers[index]!(ok));

    // A is saved, and B's rename opens before main answers: B's field and its text stay, and so does focus.
    await rename(0);
    type(field(), 'A two');
    key('Enter');
    await rename(1);
    type(field(), 'B two');
    await answer(0);
    expect(field()!.value).toBe('B two');
    expect(document.activeElement).toBe(field());
    key('Escape');
    // A is saved, left, and renamed again: the first answer isn't about this field.
    await rename(0);
    type(field(), 'A three');
    key('Enter');
    key('Escape');
    await rename(0);
    type(field(), 'A four');
    await answer(1);
    expect(field()!.value).toBe('A four');
    // Typed on after Enter: what was typed since stays.
    key('Enter');
    type(field(), 'A five');
    await answer(2);
    expect(field()!.value).toBe('A five');
    key('Enter');
    await answer(3);
    expect(field()).toBeNull();
    expect(calls.renameChat.mock.calls.map((call) => call[0])).toEqual([A, A, A, A]);
    expect(calls.renameChat).not.toHaveBeenCalledWith(B, expect.anything());
    calls.renameChat.mockImplementation(async () => true);
  });

  test('chat-list-editors-return-focus', async () => {
    const chats = ['A', 'B'].map((name, i) => ({ id: `00000000-0000-4000-8000-00000000000${i}`, title: name, tabId: 1, updatedAt: 2 - i, running: false, archived: false }));
    render(createElement(AgentChatList, { chats, activeId: chats[0]!.id, onSelected: () => undefined, onOpenRetention: () => undefined, chatRetention: '30d' }));
    const more = () => byTestId(AGENT_POLISH_TEST_IDS.chatMore)!;
    const settled = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
    const pick = async (id: string) => {
      act(() => more().focus());
      await chatMenu(id);
      await settled();
    };
    const field = () => byTestId('agent-chat-rename-input');
    const key = (name: string) => act(() => field()!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true })));
    // Export opens the formats, on the first; picked again it closes them, and focus is on the row's menu button.
    await pick('agent-chat-export-toggle');
    expect(document.activeElement).toBe(byTestId('agent-export-markdown'));
    await pick('agent-chat-export-toggle');
    expect(byTestId('agent-chat-export')).toBeNull();
    expect(document.activeElement).toBe(more());
    // Rename, left with Escape or saved with Enter.
    for (const name of ['Escape', 'Enter']) {
      await pick('agent-chat-rename');
      expect(document.activeElement).toBe(field());
      key(name);
      await settled();
      expect(field()).toBeNull();
      expect(document.activeElement, name).toBe(more());
    }
    // The open chat's row: its Rename word.
    click(byTestId('agent-chat-rename'));
    expect(document.activeElement).toBe(field());
    key('Escape');
    expect(document.activeElement).toBe(byTestId('agent-chat-rename'));
    // Focus moved elsewhere while the save is on its way stays there.
    click(byTestId('agent-chat-rename'));
    key('Enter');
    act(() => byTestId('agent-chats-search')!.focus());
    await settled();
    expect(field()).toBeNull();
    expect(document.activeElement).toBe(byTestId('agent-chats-search'));
    // A search or the other filter closes what a row had open: back in the list, the row doesn't take focus from them.
    for (const open of ['agent-chat-rename', 'agent-chat-export-toggle']) {
      await pick(open);
      act(() => byTestId('agent-chats-search')!.focus());
      type(byTestId('agent-chats-search'), 'x');
      expect(allByTestId('agent-chat-item')).toHaveLength(0);
      type(byTestId('agent-chats-search'), '');
      expect(allByTestId('agent-chat-item')).toHaveLength(2);
      expect(document.activeElement, open).toBe(byTestId('agent-chats-search'));
      await pick(open);
      act(() => byTestId('agent-chats-filter-archived')!.focus());
      click(byTestId('agent-chats-filter-archived'));
      act(() => byTestId('agent-chats-filter-active')!.focus());
      click(byTestId('agent-chats-filter-active'));
      expect(document.activeElement, open).toBe(byTestId('agent-chats-filter-active'));
    }
  });

  test('chat-list-refresh-keeps-an-open-row', async () => {
    const DAY = 86_400_000;
    const base = { tabId: 1, running: false, archived: false };
    const A = { ...base, id: 'A', title: 'Green tea', updatedAt: Date.now() - 5 * DAY };
    const B = { ...base, id: 'B', title: 'Oolong tea', updatedAt: Date.now() - 6 * DAY };
    const show = (chats: readonly (typeof A)[]) => render(createElement(AgentChatList, { chats, activeId: null, onSelected: () => undefined, onOpenRetention: () => undefined, chatRetention: '30d' }));
    const field = () => byTestId('agent-chat-rename-input') as HTMLInputElement | null;
    const titles = () => allByTestId('agent-chat-title').map((el) => el.textContent);
    const searched = async (answer: readonly (typeof A)[], run: () => void) => {
      calls.listChats.mockClear();
      calls.listChats.mockResolvedValueOnce([...answer]);
      run();
      await act(async () => vi.waitFor(() => expect(calls.listChats).toHaveBeenCalled()));
      await flush();
    };
    const enter = () => act(() => field()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    let answer: (ok: boolean) => void = () => undefined;
    calls.renameChat.mockImplementation(() => new Promise((resolve) => (answer = resolve)));

    show([A, B]);
    await searched([A, B], () => type(byTestId('agent-chats-search'), 'tea'));
    // Renamed to what the search doesn't find, and typed on: main's state comes first, and the search runs again without it.
    await chatMenu('agent-chat-rename');
    const open = field()!;
    type(open, 'Matcha');
    enter();
    type(open, 'Matcha notes');
    const renamed = { ...A, title: 'Matcha', updatedAt: Date.now() };
    await searched([B], () => show([renamed, B]));
    expect(field()).toBe(open);
    expect(open.value).toBe('Matcha notes');
    expect(document.activeElement).toBe(open);
    await act(async () => answer(true));
    expect(field()).toBe(open);
    // Done with it, the row goes, as the search says.
    await act(async () => void open.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(titles()).toEqual(['Oolong tea']);

    // The same for a rename opened again before the refresh, for export formats, and for a new day's group.
    await searched([A, B], () => type(byTestId('agent-chats-search'), 'tea '));
    await chatMenu('agent-chat-rename');
    const again = field()!;
    await searched([B], () => show([{ ...renamed, title: 'Sencha' }, B]));
    expect(field()).toBe(again);
    await searched([A, B], () => type(byTestId('agent-chats-search'), 'tea'));
    expect(field()).toBeNull();
    await chatMenu('agent-chat-export-toggle');
    const formats = byTestId('agent-chat-export')!;
    await searched([B], () => show([{ ...renamed, title: 'Hojicha' }, B]));
    expect(byTestId('agent-chat-export')).toBe(formats);
    expect(titles()).toEqual(['Hojicha', 'Oolong tea']);
    // Archived from its own row, it goes at once.
    await chatMenu('agent-chat-archive');
    expect(byTestId('agent-chat-export')).toBeNull();
    // Nor does a deleted chat stay.
    type(byTestId('agent-chats-search'), '');
    show([A, B]);
    await chatMenu('agent-chat-rename');
    show([B]);
    expect(field()).toBeNull();
    calls.renameChat.mockImplementation(async () => true);
  });

  test('chat-list-stands-still-while-a-row-is-open', async () => {
    // Only the clock is the test's.
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 5, 10, 23, 55));
      const at = (minutes: number) => Date.now() - minutes * 60_000;
      const base = { tabId: 1, running: false, archived: false };
      const A = { ...base, id: 'A', title: 'Green tea', updatedAt: at(10), running: true };
      const B = { ...base, id: 'B', title: 'Oolong tea', updatedAt: at(5) };
      const C = { ...base, id: 'C', title: 'White tea', updatedAt: at(10) };
      const show = (chats: readonly (typeof A)[]) => render(createElement(AgentChatList, { chats, activeId: null, onSelected: () => undefined, onOpenRetention: () => undefined, chatRetention: '30d' }));
      const field = () => byTestId('agent-chat-rename-input') as HTMLInputElement | null;
      const pick = (index: number, action: string) => pickFromMenu(allByTestId(AGENT_POLISH_TEST_IDS.chatMore)[index]!, action);
      const days = () => allByTestId(AGENT_POLISH_TEST_IDS.day).map((el) => [el.textContent, el.parentElement!.querySelectorAll('li').length]);
      const names = () => allByTestId('agent-chat-item').map((row) => row.querySelector('[data-testid="agent-chat-title"]')?.textContent ?? '(renaming)');
      const answers: ((ok: boolean) => void)[] = [];
      calls.renameChat.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));

      // Another chat's rename is on its way, and this one's draft is typed. Focus is in the search.
      show([B, A, C]);
      await pick(0, 'agent-chat-rename');
      type(field(), 'Black tea');
      act(() => field()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
      await pick(1, 'agent-chat-rename');
      const open = field()!;
      type(open, 'a draft');
      const search = byTestId('agent-chats-search')!;
      act(() => search.focus());
      const same = (what: string, rows: readonly string[]) => {
        expect(field(), what).toBe(open);
        expect(open.value, what).toBe('a draft');
        expect(document.activeElement, what).toBe(search);
        expect(names(), what).toEqual(rows);
        expect(days(), what).toEqual([['Today', rows.length]]);
      };
      // Its turn ends after midnight.
      vi.setSystemTime(new Date(2026, 5, 11, 0, 5));
      const ended = { ...A, running: false, updatedAt: Date.now() };
      show([ended, B, C]);
      same('a turn ends', ['Oolong tea', '(renaming)', 'White tea']);
      expect(open.closest('li')!.dataset['running']).toBe('false');
      const renamed = { ...B, title: 'Black tea', updatedAt: Date.now() };
      show([renamed, ended, C]);
      await act(async () => answers[0]!(true));
      same('another is renamed', ['Black tea', '(renaming)', 'White tea']);
      const archived = { ...C, archived: true };
      show([renamed, ended, archived]);
      same('another is archived', ['Black tea', '(renaming)', 'White tea']);
      expect(allByTestId('agent-chat-item')[2]!.dataset['archived']).toBe('true');
      const added = { ...base, id: 'D', title: 'A new chat', updatedAt: Date.now() };
      show([added, ended, archived]);
      same('another is deleted, and one is new', ['(renaming)', 'White tea']);
      // Closed, the list is main's again.
      act(() => open.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
      expect(names()).toEqual(['A new chat', 'Green tea']);

      // The first of two chats of the same time stays the first. A deleted chat's open field holds nothing still.
      const twin = { ...added, id: 'E', title: 'Its twin' };
      const old = { ...base, id: 'F', title: 'An old chat', updatedAt: at(10_000) };
      show([added, twin, old]);
      await pick(0, 'agent-chat-export-toggle');
      expect(names()).toEqual(['A new chat', 'Its twin', 'An old chat']);
      show([added, twin]);
      expect(days()).toEqual([['Today', 2]]);
      show([ended, twin]);
      expect(names()).toEqual(['Green tea', 'Its twin']);

      // Opened between a new search and its answer, a row shows what the new search found.
      const found = async (snippet: string, query: string, before?: () => Promise<void>) => {
        calls.listChats.mockClear();
        calls.listChats.mockResolvedValueOnce([{ ...twin, match: { snippet, start: 0, length: 3 } }]);
        type(search, query);
        await before?.();
        await act(async () => vi.waitFor(() => expect(calls.listChats).toHaveBeenCalled()));
        await flush();
        expect(byTestId('agent-chat-snippet')!.textContent).toBe(snippet);
      };
      await found('oolong is fresh', 'ool');
      await found('hot water', 'hot', () => pick(0, 'agent-chat-export-toggle'));
      expect(byTestId('agent-chat-export')).not.toBeNull();
    } finally {
      vi.useRealTimers();
      calls.renameChat.mockImplementation(async () => true);
    }
  });

  test('skills-list-marks-builtins', async () => {
    calls.skillDetail.mockResolvedValue(DETAIL);
    render(createElement(AgentSkills, { skills: SKILLS }));
    // By job, the user's own last.
    expect(allByTestId(AGENT_POLISH_TEST_IDS.skillGroup).map((group) => [group.querySelector('h3')!.textContent, group.querySelectorAll('[data-testid="agent-skill-item"]').length])).toEqual([
      [AGENT_SKILL_JOBS[0].label, 1],
      [AGENT_SKILL_JOBS[1].label, 1],
      [SKILL_USER_GROUP_LABEL, 1],
    ]);
    const items = allByTestId('agent-skill-item');
    // Closed: the name, one line and the switch; whose it is and its actions open with the name.
    expect(items[0]!.textContent).toContain('Summarise the audit.');
    expect(byTestId('agent-skill-badge')).toBeNull();
    for (const skill of SKILLS) await openSkill(skill.id);
    expect(items[0]!.querySelector(`[data-testid="${AGENT_POLISH_TEST_IDS.skillOpen}"]`)!.getAttribute('aria-expanded')).toBe('true');
    expect(items[0]!.querySelector(`[data-testid="${AGENT_POLISH_TEST_IDS.skillText}"]`)!.textContent).toBe(DETAIL.instructions);
    calls.skillDetail.mockReset();
    calls.skillDetail.mockResolvedValue(null);
    expect(items.map((item) => [item.dataset['skillId'], item.querySelector('[data-testid="agent-skill-badge"]')!.textContent])).toEqual([
      ['audit-this-page', SKILL_BUILTIN_LABEL],
      ['rewrite-title-meta', SKILL_BUILTIN_LABEL],
      ['plain-skill', SKILL_USER_LABEL],
    ]);
    // A built-in offers only "Duplicate to edit"; the user's skill can be edited and deleted.
    expect(items[0]!.querySelector('[data-testid="agent-skill-duplicate"]')!.textContent).toBe(SKILL_DUPLICATE_LABEL);
    expect(items[0]!.querySelector('[data-testid="agent-skill-edit"], [data-testid="agent-skill-delete"]')).toBeNull();
    expect(items[2]!.querySelector('[data-testid="agent-skill-edit"]')).not.toBeNull();
    expect(items[2]!.querySelector('[data-testid="agent-skill-delete"]')).not.toBeNull();
  });

  test('skills-library-search-and-switches', async () => {
    const library = [SKILLS[0]!, { ...SKILLS[1]!, enabled: false }, SKILLS[2]!];
    render(createElement(AgentSkills, { skills: library }));
    const ids = () => allByTestId('agent-skill-item').map((item) => item.dataset['skillId']);
    const search = byTestId('agent-skills-search') as HTMLInputElement;
    expect(search.placeholder).toBe(SKILL_LIBRARY_WORDS.searchPlaceholder);
    // A switched-off skill stays in the list, with its switch off (and says Off); the others say On.
    expect(ids()).toEqual(['audit-this-page', 'rewrite-title-meta', 'plain-skill']);
    const switches = () => allByTestId('agent-skill-switch') as HTMLInputElement[];
    expect(switches().map((box) => [box.checked, box.getAttribute('role'), box.closest('label')!.textContent])).toEqual([
      [true, 'switch', SKILL_LIBRARY_WORDS.on],
      [false, 'switch', SKILL_LIBRARY_WORDS.off],
      [true, 'switch', SKILL_LIBRARY_WORDS.on],
    ]);
    expect(switches().map((box) => box.getAttribute('aria-label'))).toEqual(['Audit this page', 'Rewrite title and meta description', 'Plain skill']);
    // Switching sends the new position for that skill; main's push then redraws the list.
    click(switches()[1]!);
    await flush();
    expect(calls.setSkillEnabled).toHaveBeenLastCalledWith('rewrite-title-meta', true);
    click(switches()[0]!);
    await flush();
    expect(calls.setSkillEnabled).toHaveBeenLastCalledWith('audit-this-page', false);
    expect(byTestId('agent-skills-message')).toBeNull();
    // A write that fails says so.
    calls.setSkillEnabled.mockResolvedValueOnce(false);
    click(switches()[2]!);
    await flush();
    expect(byTestId('agent-skills-message')!.textContent).toBe('That switch could not be saved. Try again.');
    // The search filters by name, description or id, and says when nothing matches.
    type(search, 'TITLE');
    expect(ids()).toEqual(['rewrite-title-meta']);
    type(search, 'plain-skill');
    expect(ids()).toEqual(['plain-skill']);
    type(search, 'no such thing');
    expect(ids()).toEqual([]);
    expect(byTestId('agent-skills-no-match')!.textContent).toBe(SKILL_LIBRARY_WORDS.noMatch);
    type(search, '');
    expect(ids()).toHaveLength(3);
    expect(byTestId('agent-skills-no-match')).toBeNull();
  });

  test('skill-editor-duplicates-edits-and-shows-errors', async () => {
    calls.skillDetail.mockResolvedValue(DETAIL);
    render(createElement(AgentSkills, { skills: SKILLS }));
    await openSkill('audit-this-page');
    click(host.querySelector('[data-skill-id="audit-this-page"] [data-testid="agent-skill-duplicate"]'));
    await flush();
    await flush();
    expect(calls.duplicateSkill).toHaveBeenCalledWith('audit-this-page');
    expect(calls.skillDetail).toHaveBeenCalledWith('audit-this-page-copy');
    const editor = byTestId('agent-skill-editor')!;
    expect(editor.dataset['mode']).toBe('update');
    expect((byTestId('agent-skill-field-id') as HTMLInputElement).readOnly).toBe(true);
    expect((byTestId('agent-skill-tool-page_audit') as HTMLInputElement).checked).toBe(true);
    expect((byTestId('agent-skill-tool-navigate') as HTMLInputElement).checked).toBe(false);
    expect((byTestId('agent-skill-ask-userNote') as HTMLInputElement).checked).toBe(true);
    // Every tool is offered with its risk.
    expect(byTestId('agent-skill-tools')!.textContent).toContain('Runs code: asks every time');
    expect(byTestId('agent-skill-slots')!.textContent).toContain('{{pageTitle}}');

    type(byTestId('agent-skill-field-name'), 'My audit');
    calls.saveSkill.mockResolvedValueOnce({ result: 'invalid', errors: [{ field: 'name', message: 'Give the skill a name.' }, { field: 'instructions', message: 'A placeholder is not an allowed slot.' }] });
    click(byTestId('agent-skill-save'));
    await flush();
    expect(calls.saveSkill).toHaveBeenLastCalledWith(
      { id: 'audit-this-page-copy', name: 'My audit', description: 'Summarise the audit.', allowedTools: ['page_audit', 'page_data'], instructions: 'Audit {{pageUrl}}. Note: {{userNote}}', inputs: [{ slot: 'userNote', label: 'Focus on' }] },
      'update',
    );
    // main's answer, inline beside its fields; the editor stays open.
    expect(byTestId('agent-skill-error-name')!.textContent).toBe('Give the skill a name.');
    expect(byTestId('agent-skill-error-instructions')!.textContent).toBe('A placeholder is not an allowed slot.');
    expect(byTestId('agent-skill-message')!.textContent).toBe(AGENT_SAVE_SKILL_MESSAGES.invalid);
    click(byTestId('agent-skill-save'));
    await flush();
    expect(byTestId('agent-skill-editor')).toBeNull();
    expect(byTestId('agent-skills-message')!.textContent).toBe(AGENT_SAVE_SKILL_MESSAGES.saved);
    calls.skillDetail.mockReset();
    calls.skillDetail.mockResolvedValue(null);
  });

  test('skill-editor-returns-to-the-first-invalid-field', async () => {
    render(createElement(AgentSkills, { skills: SKILLS }));
    click(byTestId('agent-skill-new'));
    const save = byTestId('agent-skill-save')!;
    const name = byTestId('agent-skill-field-name')!;
    const id = byTestId('agent-skill-field-id')!;
    const toolError = { field: 'allowedTools', message: 'Check the tools.' };
    calls.saveSkill.mockResolvedValueOnce({ result: 'invalid', errors: [toolError, { field: 'name', message: 'Give the skill a name.' }] });
    click(save);
    await flush();
    expect(document.activeElement).toBe(name);
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(name.getAttribute('aria-describedby')!)).toBe(byTestId('agent-skill-error-name'));
    type(name, 'My audit');
    expect(name.hasAttribute('aria-invalid')).toBe(false);
    expect(byTestId('agent-skill-error-name')).toBeNull();
    expect(byTestId('agent-skill-error-allowedTools')).not.toBeNull();

    calls.saveSkill.mockResolvedValueOnce({ result: 'invalid', errors: [toolError] });
    click(save);
    await flush();
    const tools = byTestId('agent-skill-tools')!;
    expect(document.activeElement).toBe(tools.querySelector('input'));
    expect(document.getElementById(tools.getAttribute('aria-describedby')!)).toBe(byTestId('agent-skill-error-allowedTools'));
    calls.saveSkill.mockResolvedValueOnce({ result: 'invalid', errors: [{ field: 'inputs', message: 'Check your placeholders.' }] });
    click(save);
    await flush();
    expect(document.activeElement).toBe(byTestId('agent-skill-ask-targetQuery'));
    type(byTestId('agent-skill-field-instructions'), 'Read this page.');
    expect(byTestId('agent-skill-error-inputs')).toBeNull();
    calls.saveSkill.mockResolvedValueOnce({ result: 'exists' });
    click(save);
    await flush();
    expect(document.activeElement).toBe(id);
    expect(document.getElementById(id.getAttribute('aria-describedby')!)?.textContent).toBe(AGENT_SAVE_SKILL_MESSAGES.exists);
    expect((name as HTMLInputElement).value).toBe('My audit');

    // Another control received focus while main was validating. Keep it there.
    const outside = document.createElement('button');
    host.append(outside);
    calls.saveSkill.mockResolvedValueOnce({ result: 'builtin-id' });
    click(save);
    outside.focus();
    await flush();
    expect(document.activeElement).toBe(outside);
  });

  test('skill-editor-new-and-delete', async () => {
    render(createElement(AgentSkills, { skills: SKILLS }));
    click(byTestId('agent-skill-new'));
    expect(byTestId('agent-skill-editor')!.dataset['mode']).toBe('create');
    type(byTestId('agent-skill-field-id'), 'fresh-one');
    calls.saveSkill.mockResolvedValueOnce({ result: 'builtin-id' });
    click(byTestId('agent-skill-save'));
    await flush();
    expect(calls.saveSkill.mock.calls.at(-1)![1]).toBe('create');
    expect(byTestId('agent-skill-message')!.textContent).toBe(AGENT_SAVE_SKILL_MESSAGES['builtin-id']);
    click(byTestId('agent-skill-cancel'));
    expect(byTestId('agent-skill-editor')).toBeNull();
    // Delete asks first, in the panel.
    await openSkill('plain-skill');
    click(host.querySelector('[data-skill-id="plain-skill"] [data-testid="agent-skill-delete"]'));
    expect(calls.deleteSkill).not.toHaveBeenCalled();
    click(byTestId('agent-skill-delete-yes'));
    await flush();
    expect(calls.deleteSkill).toHaveBeenCalledWith('plain-skill');
    expect(byTestId('agent-skills-message')!.textContent).toBe('Skill deleted.');
  });

  test('skill-editor-warns-about-builtin-names-and-acting-tools', () => {
    render(createElement(AgentSkills, { skills: SKILLS }));
    click(byTestId('agent-skill-new'));
    const warnings = () => [...host.querySelectorAll('[data-testid="agent-skill-warning"]')].map((el) => el.textContent);
    expect(warnings()).toEqual([]);
    type(byTestId('agent-skill-field-name'), 'audit this page');
    expect(warnings()).toEqual([SKILL_WARNINGS.builtinName]);
    click(byTestId('agent-skill-tool-navigate'));
    expect(warnings()).toEqual([SKILL_WARNINGS.builtinName, SKILL_WARNINGS.actingTools]);
  });

  test('skill-import-review-sheet', async () => {
    const hostile = 'Read {{pageUrl}}. <img src=x onerror="alert(1)"> **bold** [link](https://evil.example)';
    const review: AgentSkillImportPreviewResult = {
      result: 'ready',
      preview: {
        token: '3b241101-e2bb-4255-8caf-4136c566a962',
        room: 2,
        items: [
          {
            index: 0,
            valid: true,
            id: 'heading-check',
            name: 'Heading check',
            description: 'Check the headings.',
            tools: ['page_data', 'page_text'],
            actingTools: false,
            conflict: 'none',
            instructions: 'Check the headings of {{pageUrl}}.\nThen {{userNote}}',
            inputs: [{ slot: 'userNote', label: 'Focus on', placeholder: null }],
            error: null,
          },
          { index: 1, valid: false, id: null, name: null, error: 'This entry is not a skill frost can read.' },
          {
            index: 2,
            valid: true,
            id: 'audit-this-page',
            name: 'Click <b>around</b>',
            description: 'Clicks the menu.',
            tools: ['page_text', 'click'],
            actingTools: true,
            conflict: 'builtin-id',
            instructions: hostile,
            inputs: [],
            error: null,
          },
        ],
      },
    };
    render(createElement(AgentSkills, { skills: SKILLS }));
    // Export all, and one of the user's skills (built-ins have no Export).
    await skillsMenu('agent-skills-export-all');
    expect(calls.exportSkills).toHaveBeenLastCalledWith('all-mine');
    expect(byTestId('agent-skills-message')!.textContent).toBe(SKILL_EXPORT_MESSAGES.saved);
    const rows = allByTestId('agent-skill-item');
    await openSkill('audit-this-page');
    await openSkill('plain-skill');
    expect(rows[0]!.querySelector('[data-testid="agent-skill-export"]')).toBeNull();
    calls.exportSkills.mockResolvedValueOnce('cancelled');
    click(rows[2]!.querySelector<HTMLElement>('[data-testid="agent-skill-export"]'));
    await flush();
    expect(calls.exportSkills).toHaveBeenLastCalledWith(['plain-skill']);
    expect(byTestId('agent-skills-message')!.textContent).toBe(SKILL_EXPORT_MESSAGES.cancelled);
    // Import…: a refusal is said plainly, and no review opens.
    calls.previewSkillImport.mockResolvedValueOnce({ result: 'not-json' });
    await skillsMenu('agent-skills-import');
    expect(calls.previewSkillImport).toHaveBeenCalledWith();
    expect(byTestId('agent-skill-import')).toBeNull();
    expect(byTestId('agent-skills-message')!.textContent).toBe(SKILL_IMPORT_MESSAGES['not-json']);

    // A review: each entry's tools, the acting-tools warning, conflicts; invalid entries can't be chosen.
    calls.previewSkillImport.mockResolvedValueOnce(review);
    await skillsMenu('agent-skills-import');
    const sheet = byTestId('agent-skill-import')!;
    expect(sheet.querySelector('h3')!.textContent).toBe(SKILL_FILE_WORDS.reviewTitle);
    expect(byTestId('agent-skill-import-explainer')!.textContent).toBe(SKILL_FILE_WORDS.reviewExplainer);
    const items = allByTestId('agent-skill-import-item');
    expect(items.map((item) => [item.dataset['index'], item.dataset['valid']])).toEqual([
      ['0', 'true'],
      ['1', 'false'],
      ['2', 'true'],
    ]);
    const tools = (item: HTMLElement) => [...item.querySelectorAll('[data-testid="agent-skill-import-tool"]')].map((el) => el.textContent);
    expect(tools(items[0]!)).toEqual([AGENT_TOOLS.page_data.label, AGENT_TOOLS.page_text.label]);
    expect(tools(items[2]!)).toEqual([AGENT_TOOLS.page_text.label, AGENT_TOOLS.click.label]);
    expect(items[0]!.querySelector('[data-testid="agent-skill-import-acting"]')).toBeNull();
    expect(items[2]!.querySelector('[data-testid="agent-skill-import-acting"]')!.textContent).toBe(SKILL_WARNINGS.actingTools);
    expect(items[2]!.querySelector('[data-testid="agent-skill-import-conflict"]')!.textContent).toBe(SKILL_IMPORT_CONFLICT_MESSAGES['builtin-id']);
    expect(items[1]!.querySelector('[data-testid="agent-skill-import-error"]')!.textContent).toBe('This entry is not a skill frost can read.');
    expect(items[1]!.querySelector('[data-testid="agent-skill-import-show"]')).toBeNull();
    const boxes = () => allByTestId('agent-skill-import-select') as HTMLInputElement[];
    expect(boxes().map((box) => [box.checked, box.disabled])).toEqual([
      [true, false],
      [false, true],
      [true, false],
    ]);
    // A name is text, never markup.
    expect(items[2]!.querySelector('b')).toBeNull();
    expect(items[2]!.textContent).toContain('Click <b>around</b>');

    // Import stays disabled until every selected entry's instructions have been opened.
    const confirm = () => byTestId('agent-skill-import-confirm') as HTMLButtonElement;
    expect(confirm().disabled).toBe(true);
    expect(byTestId('agent-skill-import-hint')!.textContent).toBe(SKILL_FILE_WORDS.openEveryFirst);
    expect(byTestId('agent-skill-import-instructions')).toBeNull();
    click(items[0]!.querySelector<HTMLElement>('[data-testid="agent-skill-import-show"]'));
    expect(items[0]!.querySelector('[data-testid="agent-skill-import-instructions"]')!.textContent).toBe('Check the headings of {{pageUrl}}.\nThen {{userNote}}');
    expect(items[0]!.querySelector('[data-testid="agent-skill-import-inputs"]')!.textContent).toContain('Focus on');
    expect(confirm().disabled).toBe(true);
    // Hiding them again does not undo having read them; the other is still unread.
    click(items[0]!.querySelector<HTMLElement>('[data-testid="agent-skill-import-show"]'));
    expect(items[0]!.querySelector('[data-testid="agent-skill-import-instructions"]')).toBeNull();
    expect(confirm().disabled).toBe(true);
    // Unselecting the unread one allows the import of the read one alone.
    click(boxes()[2]!);
    expect(confirm().disabled).toBe(false);
    expect(byTestId('agent-skill-import-hint')).toBeNull();
    click(boxes()[2]!);
    expect(confirm().disabled).toBe(true);
    // The hostile instructions are inert text: no element, no link, no image.
    click(items[2]!.querySelector<HTMLElement>('[data-testid="agent-skill-import-show"]'));
    const shown = items[2]!.querySelector<HTMLElement>('[data-testid="agent-skill-import-instructions"]')!;
    expect(shown.textContent).toBe(hostile);
    expect(shown.children).toHaveLength(0);
    expect(sheet.querySelector('img, a')).toBeNull();
    expect(confirm().disabled).toBe(false);
    // Confirmed: main gets the token and the selected entries, in file order.
    click(confirm());
    await flush();
    expect(calls.importSkills).toHaveBeenLastCalledWith('3b241101-e2bb-4255-8caf-4136c566a962', [0, 2]);
    expect(byTestId('agent-skill-import')).toBeNull();
    expect(byTestId('agent-skills-message')!.textContent).toBe(SKILL_IMPORT_MESSAGES.imported);

    // More selected than fit: disabled with the reason. Cancel tells main to drop the token.
    calls.previewSkillImport.mockResolvedValueOnce({ result: 'ready', preview: { ...review.preview, room: 1 } });
    await skillsMenu('agent-skills-import');
    for (const show of allByTestId('agent-skill-import-show')) click(show);
    expect(confirm().disabled).toBe(true);
    expect(byTestId('agent-skill-import-hint')!.textContent).toBe(SKILL_FILE_WORDS.overRoom);
    click(byTestId('agent-skill-import-cancel'));
    await flush();
    expect(calls.cancelSkillImport).toHaveBeenLastCalledWith('3b241101-e2bb-4255-8caf-4136c566a962');
    expect(byTestId('agent-skill-import')).toBeNull();
    expect(byTestId('agent-skills-message')!.textContent).toBe(SKILL_IMPORT_MESSAGES.cancelled);
    expect(calls.importSkills).toHaveBeenCalledTimes(1);

    // A refused import keeps nothing open and says why.
    calls.previewSkillImport.mockResolvedValueOnce(review);
    await skillsMenu('agent-skills-import');
    for (const show of allByTestId('agent-skill-import-show')) click(show);
    calls.importSkills.mockResolvedValueOnce({ result: 'expired' });
    click(confirm());
    await flush();
    expect(byTestId('agent-skill-import')).toBeNull();
    expect(byTestId('agent-skills-message')!.textContent).toBe(SKILL_IMPORT_MESSAGES.expired);
  });
});
