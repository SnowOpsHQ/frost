// Acceptance: specs/agent-cli.feature.md (cli-proxy, cli-lifecycle, cli-turn-binding, cli-chat-only)
import { afterEach, expect, test, vi } from 'vitest';
import type { MainToRuntimeMessage } from '@app/specs/agent-protocol.schema';
import { AGENT_PROXY_LIMITS } from '@app/specs/agent-proxy.spec';
import { CLI_ROUTES, cliModelId, cliRequestUrl, DEFAULT_MODEL_ID, MODEL_REQUESTS, type CliRoute } from '@app/specs/agent-tools.spec';
import { createCheckHarness } from './check-harness';
import { CliFailure } from '../cli/failure';

afterEach(() => vi.useRealTimers());

const settings = (route: CliRoute) => ({ route, modelId: cliModelId(route) });
const http = { route: 'gateway', modelId: DEFAULT_MODEL_ID } as const;
const start: Extract<MainToRuntimeMessage, { type: 'chat.start' }> = { ...http, type: 'chat.start', chatId: 'chat', systemPrompt: '', messages: [{ role: 'user', content: 'Hi' }], allowedTools: [], mcpTools: [], reasoningEffort: 'auto' } as const;
const prompt = 'Tell me about the page.\n--help';
const request = (route: CliRoute) => ({
  type: 'fetch.request', requestId: 'r1', url: cliRequestUrl(route), method: 'POST', headers: [], body: JSON.stringify({ model: 'default', prompt }),
});
const setup = async (route: CliRoute, answer: () => Promise<string>) => {
  const runCli = vi.fn((_route: CliRoute, _prompt: string, _signal: AbortSignal) => answer());
  const h = await createCheckHarness({ settings: settings(route), runCli });
  expect(h.host.send({ ...start, ...settings(route) })).toBe(true);
  return { ...h, runCli };
};

test.each(CLI_ROUTES)('cli-proxy: only the fixed prompt reaches the launcher (%s)', async (route) => {
  const h = await setup(route, async () => 'Hi 🌱');
  h.runtime.post(request(route));
  await h.flush();
  expect(h.runCli).toHaveBeenCalledExactlyOnceWith(route, prompt, expect.any(AbortSignal));
  expect(h.fetch).not.toHaveBeenCalled();
  expect(h.answersTo('r1')).toEqual([
    expect.objectContaining({ type: 'fetch.response-start', status: 200 }),
    { type: 'fetch.chunk', requestId: 'r1', bytes: new TextEncoder().encode('Hi 🌱') },
    { type: 'fetch.end', requestId: 'r1' },
  ]);
  expect(h.proxy!.state().active).toBe(0);
  h.host.dispose();
});

test('cli-proxy: rejects other routes, headers, programs and arguments, even on a live turn', async () => {
  const h = await setup('pi', async () => 'wrong');
  const bad = [
    { url: cliRequestUrl('antigravity') }, { url: MODEL_REQUESTS.gateway[0]!.url }, { method: 'GET' },
    { headers: [['user-agent', 'ai-sdk-pi/1']] }, { body: null }, { body: 'null' }, { body: '{' }, { body: new Uint8Array([255]) },
    ...[{ model: 'other', prompt }, { prompt }, { model: 'default', prompt: '  ' }, { model: 'default', prompt: ['-h'] },
        { model: 'default', prompt, args: [] }, { model: 'default', prompt, executable: 'claude' }].map((value) => ({ body: JSON.stringify(value) })),
  ];
  for (const [index, changes] of bad.entries()) {
    const requestId = `bad-${index}`;
    h.runtime.post({ ...request('pi'), requestId, ...changes });
    await h.flush();
    expect(h.answersTo(requestId)).toMatchObject([{ type: 'fetch.error', code: 'refused' }]);
  }
  expect(h.runCli).not.toHaveBeenCalled();
  expect(h.fetch).not.toHaveBeenCalled();
  h.host.dispose();
});

test.each([
  ['too-large', 'too-large'], ['not-found', 'cli-not-found'], ['spawn-failed', 'cli-spawn-failed'],
  ['bad-output', 'cli-bad-output'], ['failed', 'cli-failed'], ['aborted', 'aborted'], ['timeout', 'timeout'], ['bad-input', 'refused'],
] as const)('cli-proxy: preserve a safe error code for %s', async (failure, code) => {
  const h = await setup('pi', async () => { throw new CliFailure(failure, 'pi'); });
  h.runtime.post(request('pi'));
  await h.flush();
  expect(h.answersTo('r1')).toMatchObject([{ type: 'fetch.error', code }]);
  h.host.dispose();
});

test('cli-proxy: failure never reveals raw diagnostics or retries', async () => {
  const h = await setup('claude-code', async () => { throw new Error('private details'); });
  h.runtime.post(request('claude-code'));
  await h.flush();
  expect(h.runCli).toHaveBeenCalledTimes(1);
  expect(h.answersTo('r1')).toMatchObject([{ type: 'fetch.error', code: 'network' }]);
  expect(JSON.stringify([h.answersTo('r1'), h.log.mock.calls])).not.toContain('private details');
  expect(h.fetch).not.toHaveBeenCalled();
  h.host.dispose();
});

test('cli-turn-binding: settings alone cannot authorize a CLI, checks and route switches never launch one', async () => {
  const runCli = vi.fn(async () => 'wrong');
  const h = await createCheckHarness({ settings: settings('pi'), runCli });
  h.runtime.post(request('pi'));
  expect(h.host.startCheck({ ...http, checkId: 'check', input: 'test', systemPrompt: '' })).toBe(true);
  h.runtime.post({ ...request('pi'), requestId: 'r2', checkId: 'check' });
  await h.flush();
  expect(h.host.send({ ...start, ...http })).toBe(true);
  h.runtime.post({ ...request('pi'), requestId: 'r3' });
  await h.flush();
  for (const id of ['r1', 'r2', 'r3']) expect(h.answersTo(id)).toMatchObject([{ type: 'fetch.error', code: 'refused' }]);
  expect(runCli).not.toHaveBeenCalled();
  expect(h.fetch).not.toHaveBeenCalled();
  h.host.dispose();
});

test('cli-turn-binding: no cross-provider send on a settings switch or a concurrent chat', async () => {
  const h = await setup('pi', async () => 'wrong');
  expect(h.host.send({ ...start, ...http, chatId: 'another' })).toBe(false);
  h.switchTo(settings('antigravity'));
  h.runtime.post(request('antigravity'));
  await h.flush();
  h.switchTo(http);
  h.runtime.post({ ...request('pi'), requestId: 'r2', url: MODEL_REQUESTS.gateway[0]!.url, headers: [['ai-language-model-id', DEFAULT_MODEL_ID]], body: JSON.stringify({ maxOutputTokens: 1024, prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }] }) });
  await h.flush();
  expect(h.runCli).not.toHaveBeenCalled();
  expect(h.fetch).not.toHaveBeenCalled();
  h.host.dispose();
});

test.each(['abort', 'stop', 'end', 'crash', 'dispose', 'timeout'] as const)('cli-lifecycle: cancel on %s, ignore late success', async (action) => {
  vi.useFakeTimers();
  let resolve!: (value: string) => void;
  const pending = new Promise<string>((done) => { resolve = done; });
  const h = await setup('pi', () => pending);
  h.runtime.post(request('pi'));
  await h.flush();
  expect(h.runCli).toHaveBeenCalledTimes(1);
  const signal = h.runCli.mock.calls[0]![2];
  expect(signal.aborted).toBe(false);
  h.runtime.post({ ...request('pi'), requestId: 'busy' });
  await h.flush();
  expect(h.runCli).toHaveBeenCalledTimes(1);
  expect(h.answersTo('busy')).toMatchObject([{ type: 'fetch.error', code: 'refused' }]);
  switch (action) {
    case 'stop':
      h.host.send({ type: 'chat.stop', chatId: 'chat' });
      h.runtime.post({ ...request('pi'), requestId: 'late' });
      break;
    case 'abort': h.runtime.post({ type: 'fetch.abort', requestId: 'r1' }); break;
    case 'end': h.runtime.post({ type: 'chat.error', chatId: 'chat', message: 'ended' }); break;
    case 'crash': h.host.restart(); break;
    case 'dispose': h.proxy!.dispose(); break;
    case 'timeout': await vi.advanceTimersByTimeAsync(AGENT_PROXY_LIMITS.maxRequestMs); break;
  }
  await h.flush();
  expect(signal.aborted).toBe(true);
  expect(h.proxy!.state().active).toBe(0);
  resolve('too late');
  await h.flush();
  expect(h.runCli).toHaveBeenCalledTimes(1);
  expect(h.answersTo('r1')).toEqual(action === 'timeout' ? [expect.objectContaining({ type: 'fetch.error', code: 'timeout' })] : []);
  h.host.dispose();
});
