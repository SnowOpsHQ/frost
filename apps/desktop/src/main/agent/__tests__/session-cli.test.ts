// Acceptance: specs/agent-cli.feature.md (cli-session, cli-turn-binding, cli-integration)
import { afterEach, expect, test, vi } from 'vitest';
import { CLI_EXECUTABLES, CLI_ROUTES, cliModelId, type CliRoute } from '@app/specs/agent-tools.spec';
import { setupSession } from './session-fakes';

let current: Awaited<ReturnType<typeof setupSession>> | undefined;
const setup = async (options: Parameters<typeof setupSession>[0]) => (current = await setupSession({ key: false, confirmAntigravity: async () => true, ...options }));
afterEach(() => {
  current?.stop();
  current = undefined;
});

test.each(CLI_ROUTES)('cli-session: detection, missing program and recovery (%s)', async (route) => {
  const model = cliModelId(route);
  const cliAvailable = vi.fn(async (_route: CliRoute) => false);
  const s = await setup({ cliAvailable });
  expect(cliAvailable).not.toHaveBeenCalled();
  expect(await s.session.setModel(route, model)).toBe(true);
  expect(s.session.getState().setup).toMatchObject({ ready: false, route, modelId: model, allowedModels: [model], reasoning: { effort: 'auto', levels: ['auto'] } });
  expect(cliAvailable).toHaveBeenCalledWith(route);
  cliAvailable.mockRejectedValueOnce(new Error('private path'));
  expect(await s.session.send(null, 'hello')).toBe('setup-needed');
  const message = s.session.getState().notice!.message;
  expect(message).toContain(CLI_EXECUTABLES[route]);
  expect(message).not.toMatch(/private path|api key|chatgpt/i);
  expect(s.starts()).toEqual([]);
  expect(s.session.getState().chats).toEqual([]);
  cliAvailable.mockResolvedValue(true);
  await s.session.refreshSetup();
  expect(s.session.getState().setup.ready).toBe(true);
  cliAvailable.mockResolvedValue(false);
  expect(await s.session.send(null, 'after removal')).toBe('setup-needed');
  expect(s.session.getState().setup.ready).toBe(false);
  cliAvailable.mockResolvedValue(true);
  expect(await s.session.send(null, 'after reinstall')).toBe('started');
  await s.until((state) => !state.running);
  expect(s.session.getState().setup.ready).toBe(true);
});

test('cli-antigravity-consent: refusal or dialog failure shares nothing and acceptance lasts one turn', async () => {
  const confirmAntigravity = vi.fn(async () => false).mockRejectedValueOnce(new Error('private')).mockResolvedValueOnce(true);
  const runCli = vi.fn(async () => 'hello');
  const s = await setup({ cliAvailable: async () => true, confirmAntigravity, runCli });
  await s.session.setModel('antigravity', 'antigravity/default');
  expect(await s.session.send(null, 'private')).toBe('setup-needed');
  expect(s.session.getState().notice!.message).not.toContain('private');
  expect(s.session.getState().chats).toEqual([]);
  expect(s.starts()).toEqual([]);
  expect(await s.session.send(null, 'go ahead')).toBe('started');
  const state = await s.until((next) => !next.running);
  expect(await s.session.send(state.active!.id, 'do not send')).toBe('setup-needed');
  expect(s.session.getState().active!.messages).toEqual(state.active!.messages);
  expect(confirmAntigravity).toHaveBeenCalledTimes(3);
  expect(runCli).toHaveBeenCalledTimes(1);
});

test.each(CLI_ROUTES)('cli-integration: typed turns, follow-up history and no frost key (%s)', async (route) => {
  const runCli = vi.fn(async (_route: CliRoute, _prompt: string, _signal: AbortSignal) => 'Page summary');
  const confirmAntigravity = vi.fn(async () => true);
  const s = await setup({ cliAvailable: async () => true, runCli, confirmAntigravity });
  const readKey = vi.spyOn(s.agent.credentials, 'hasKey');
  expect(await s.session.setModel(route, cliModelId(route))).toBe(true);
  expect(await s.session.setReasoningEffort('high')).toBe(true);
  expect(s.session.getState().setup.ready).toBe(true);
  expect(await s.session.send(null, 'Check my page')).toBe('started');
  const state = await s.until((next) => !next.running);
  expect(state.active).toMatchObject({ error: null, modelId: cliModelId(route), messages: [{ text: 'Check my page' }, { text: 'Page summary' }] });
  expect(s.starts()[0]).toMatchObject({ route, modelId: cliModelId(route), reasoningEffort: 'auto' });
  expect(await s.session.send(state.active!.id, 'Explain that')).toBe('started');
  await s.until((next) => !next.running);
  expect(runCli).toHaveBeenCalledTimes(2);
  expect(confirmAntigravity).toHaveBeenCalledTimes(route === 'antigravity' ? 2 : 0);
  expect(runCli.mock.calls[1]![0]).toBe(route);
  const prompt = runCli.mock.calls[1]![1];
  for (const text of ['Check my page', 'Page summary', 'Explain that']) expect(prompt).toContain(text);
  expect(readKey).not.toHaveBeenCalled();
  expect(s.logs.join(' ')).not.toContain('Check my page');
});

test('cli-integration: the Approval Card gates a real tool round trip', async () => {
  const runCli = vi.fn(async (_route: CliRoute, _prompt: string) => 'Stayed here.')
    .mockResolvedValueOnce('<frost-tool-call>{"name":"navigate","input":{"url":"https://shop.example.com/next"}}</frost-tool-call>');
  const s = await setup({ cliAvailable: async () => true, runCli });
  await s.session.setModel('pi', 'pi/default');
  expect(await s.session.send(null, 'Open the next page')).toBe('started');
  const waiting = await s.until((state) => state.approval !== null || !state.running);
  expect(waiting.approval?.request.toolName).toBe('navigate');
  expect(runCli).toHaveBeenCalledTimes(1);
  expect(await s.session.answerApproval(waiting.approval!.request.id, 'deny')).toBe('answered');
  const done = await s.until((state) => !state.running);
  expect(s.runner.calls).toEqual([]);
  expect(runCli.mock.calls[1]![1]).toContain('denied');
  expect(done.active!.messages.at(-1)!.text).toBe('Stayed here.');
});

test('cli-turn-binding: a switch while detecting a program never redirects the message', async () => {
  const cliAvailable = vi.fn(async (_route: CliRoute) => true);
  const runCli = vi.fn(async () => 'unexpected');
  const s = await setup({ cliAvailable, runCli });
  await s.session.setModel('pi', 'pi/default');
  let release!: (found: boolean) => void;
  cliAvailable.mockReturnValueOnce(new Promise<boolean>((done) => { release = done; }));
  const sending = s.session.send(null, 'For Pi only');
  await s.session.setModel('claude-code', 'claude-code/default');
  release(true);
  expect(await sending).toBe('setup-needed');
  expect(s.starts()).toEqual([]);
  expect(s.session.getState().setup).toMatchObject({ route: 'claude-code', ready: true });
  expect(runCli).not.toHaveBeenCalled();
});
