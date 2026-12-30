// @vitest-environment jsdom
// Spec: specs/agent-scenery.spec.ts (SCENERY_TEST_IDS)
// Acceptance: specs/agent-scenery.feature.md (The message box: scenery-is-decoration, scenery-hears-the-message)
import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { SCENERY_TEST_IDS } from '@app/specs/agent-scenery.spec';
import { SKILLS } from './agent-fixtures';

const send = vi.hoisted(() => vi.fn(async (..._args: unknown[]): Promise<string> => 'started'));
vi.mock('../agent-actions', () => ({ agentActions: { send, stop: vi.fn(async () => true) } }));
const stage = vi.hoisted(() => ({ wrote: vi.fn(), sent: vi.fn(), room: vi.fn(), end: vi.fn() }));
const startStage = vi.hoisted(() => vi.fn((_: unknown) => stage));
vi.mock('../components/agent/scenery/stage', () => ({ startStage }));

const { AgentComposer } = await import('../components/agent/AgentComposer');
const { setSceneryShown, setSeasonChoice } = await import('../scenery');
const menus = await import('../components/agent/AgentMenus');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;
const inputRef = createRef<HTMLTextAreaElement>();
const show = async (props: Partial<Parameters<typeof AgentComposer>[0]> = {}) => {
  await act(async () => root.render(createElement(AgentComposer, { menus, chatId: 'a', running: false, stopChatId: null, inputRef, skills: SKILLS, ...props })));
  // The scene's drawing is a chunk of its own.
  await act(async () => vi.dynamicImportSettled());
};
const byTestId = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const field = () => byTestId('agent-input') as HTMLTextAreaElement;
const type = (value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), value);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });
const enter = () => act(async () => void field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
const canvases = () => [...host.querySelectorAll('canvas')];

beforeEach(() => {
  // 8 px a character: jsdom has no canvas and no layout.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ font: '', measureText: (text: string) => ({ width: text.length * 8 }) } as never);
  vi.spyOn(HTMLTextAreaElement.prototype, 'clientWidth', 'get').mockReturnValue(324);
  host = document.createElement('div');
  host.className = 'agent-main';
  document.body.append(host);
  root = createRoot(host);
  setSeasonChoice('winter');
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setSceneryShown(true);
  vi.restoreAllMocks();
  vi.clearAllMocks();
  startStage.mockImplementation(() => stage);
  send.mockResolvedValue('started');
});

describe('scenery-is-decoration', () => {
  test('two canvases, hidden from assistive technology and the Tab key', async () => {
    await show();
    expect(canvases().map((canvas) => canvas.dataset['testid'])).toEqual([SCENERY_TEST_IDS.glow, SCENERY_TEST_IDS.canvas]);
    for (const canvas of canvases()) {
      expect(canvas.getAttribute('aria-hidden')).toBe('true');
      expect(canvas.tabIndex).toBe(-1);
      expect(canvas.textContent).toBe('');
    }
    // The light is under the box's words, the scene outside the box.
    expect(byTestId('agent-composer')!.contains(byTestId(SCENERY_TEST_IDS.glow))).toBe(true);
    expect(byTestId('agent-composer')!.contains(byTestId(SCENERY_TEST_IDS.canvas))).toBe(false);
    expect(byTestId(SCENERY_TEST_IDS.canvas)!.dataset['season']).toBe('winter');
  });

  test('none while it is off, or while a request waits for an answer', async () => {
    await show();
    act(() => field().focus());
    type('Half a question');
    // Turned off, then on, in App Settings: the message and the focus are as they were.
    await act(async () => setSceneryShown(false));
    expect(canvases()).toEqual([]);
    expect(stage.end).toHaveBeenCalledTimes(1);
    expect(field().value).toBe('Half a question');
    expect(document.activeElement).toBe(field());
    await act(async () => setSceneryShown(true));
    expect(canvases()).toHaveLength(2);
    expect(field().value).toBe('Half a question');
    expect(document.activeElement).toBe(field());
    await show({ running: true, waiting: true });
    expect(canvases()).toEqual([]);
  });

  test('a page in full screen over the panel hides the scene, and changes nothing else', async () => {
    await show();
    type('Half a question');
    await show({ covered: true });
    expect((byTestId(SCENERY_TEST_IDS.canvas) as HTMLCanvasElement).hidden).toBe(true);
    expect(stage.end).not.toHaveBeenCalled();
    expect(field().value).toBe('Half a question');
    await show();
    expect((byTestId(SCENERY_TEST_IDS.canvas) as HTMLCanvasElement).hidden).toBe(false);
  });

  test('sending is the same with it off, or without anything to draw it on', async () => {
    startStage.mockReturnValueOnce(null as never);
    await show();
    type('Audit this page');
    await enter();
    await act(async () => setSceneryShown(false));
    type('And this one');
    await enter();
    expect(send.mock.calls).toEqual([
      ['a', 'Audit this page'],
      ['a', 'And this one'],
    ]);
    expect(field().value).toBe('');
  });

  test('another season ends the last scene and starts its own', async () => {
    await show();
    expect(startStage).toHaveBeenCalledTimes(1);
    setSeasonChoice('summer');
    await show();
    expect(stage.end).toHaveBeenCalledTimes(1);
    expect(startStage).toHaveBeenCalledTimes(2);
    expect(byTestId(SCENERY_TEST_IDS.canvas)!.dataset['season']).toBe('summer');
  });
});

describe('scenery-hears-the-message', () => {
  /** The last report: how long the message is, and whether a key made it longer. */
  const heard = () => {
    const [typed, , byKey] = stage.wrote.mock.lastCall!;
    return [typed, byKey];
  };

  test('a longer message is a key press, a shorter one is not', async () => {
    await show();
    expect(heard()).toEqual([0, false]);
    type('Tit');
    expect(heard()).toEqual([3, true]);
    type('Ti');
    expect(heard()).toEqual([2, false]);
    expect(stage.sent).not.toHaveBeenCalled();
  });

  test('it knows where along the box the caret is', async () => {
    await show();
    const caret = () => stage.wrote.mock.lastCall![1] as number;
    expect(caret()).toBe(12);
    type('Fix the title');
    expect(caret()).toBe(12 + 13 * 8);
    // On its own line, and wrapped at the field's width (300 px of words).
    type('Fix the title\nand');
    expect(caret()).toBe(12 + 3 * 8);
    type('x'.repeat(40));
    expect(caret()).toBe(12 + 20);
  });

  test('a started message is one send, a refused one is none', async () => {
    await show();
    send.mockResolvedValueOnce('no-key');
    type('Audit');
    await enter();
    expect(stage.sent).not.toHaveBeenCalled();
    expect(field().value).toBe('Audit');
    await enter();
    expect(stage.sent).toHaveBeenCalledTimes(1);
    expect(heard()).toEqual([0, false]);
  });

  test('a chat with a longer draft is not typing, nor a send', async () => {
    await show();
    type('A long question about the title');
    await show({ chatId: 'b' });
    expect(heard()).toEqual([0, false]);
    await show({ chatId: 'a' });
    expect(heard()).toEqual([31, false]);
    expect(stage.sent).not.toHaveBeenCalled();
  });
});
