// Spec: specs/agent-protocol.schema.ts (MainToRuntimeMessageSchema, RuntimeToMainMessageSchema,
// AGENT_PROTOCOL_LIMITS, MAIN_TO_RUNTIME_MESSAGE_TYPES, RUNTIME_TO_MAIN_MESSAGE_TYPES, isBoundedJson),
// specs/agent-tools.spec.ts (CHAT_MAX_MESSAGES, TOOL_RESULT_MAX_CHARS), specs/agent-reasoning.spec.ts
// (REASONING_EFFORTS: chat.start.reasoningEffort, protocol version 8), specs/ai-checks.spec.ts
// (AI_CHECK_LIMITS, AI_CHECK_ERROR_CODES: check.start / check.stop / check.finish / check.error and
// fetch.request.checkId, protocol version 9), specs/agent-tools.spec.ts (read_attached_tab, protocol version 10)
// Acceptance: specs/agent-protocol.feature.md (Protocol), specs/agent-attach.feature.md
import { describe, expect, test } from 'vitest';
import type { z } from 'zod';
import {
  AGENT_PROTOCOL_LIMITS,
  AGENT_PROTOCOL_VERSION,
  isBoundedJson,
  LOCKDOWN_TARGETS,
  MAIN_TO_RUNTIME_MESSAGE_TYPES,
  MainToRuntimeMessageSchema,
  RUNTIME_TO_MAIN_MESSAGE_TYPES,
  RuntimeToMainMessageSchema,
  ToolResultSchema,
} from '@app/specs/agent-protocol.schema';
import { REASONING_EFFORTS } from '@app/specs/agent-reasoning.spec';
import { AI_CHECK_ERROR_CODES, AI_CHECK_LIMITS } from '@app/specs/ai-checks.spec';
import { CHAT_MAX_MESSAGES, MAX_TOOL_STEPS, TOOL_RESULT_MAX_CHARS } from '@app/specs/agent-tools.spec';

const L = AGENT_PROTOCOL_LIMITS;
const CHAT = 'chat-1';
const okResult = { ok: true, output: { untrusted: true, source: 'page_text: https://example.com/', data: { text: 'Hello' } } } as const;

const mainToRuntime = [
  {
    type: 'chat.start',
    chatId: CHAT,
    messages: [
      { role: 'user', content: 'Audit this page' },
      { role: 'assistant', content: '', toolCalls: [{ callId: 'call_1', toolName: 'page_audit', input: {} }] },
      { role: 'tool', callId: 'call_1', toolName: 'page_audit', result: okResult },
      { role: 'assistant', content: 'Done.', toolCalls: [] },
      { role: 'user', content: 'Now click the first link' },
    ],
    systemPrompt: 'You are frost.',
    modelId: 'anthropic/claude-sonnet-5-5',
    route: 'gateway',
    allowedTools: ['page_audit', 'click', 'mcp__docs__search'],
    mcpTools: [{ name: 'mcp__docs__search', description: 'Untrusted tool from Docs: Searches.', inputSchema: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] } }],
    reasoningEffort: 'high',
  },
  { type: 'chat.stop', chatId: CHAT },
  { type: 'tool.result', chatId: CHAT, callId: 'call_1', result: okResult },
  { type: 'tool.result', chatId: CHAT, callId: 'call_2', result: { ok: false, error: { code: 'denied', message: 'The user said no.' } } },
  { type: 'fetch.response-start', requestId: 'r1', status: 200, statusText: 'OK', headers: [['content-type', 'text/event-stream']] },
  { type: 'fetch.chunk', requestId: 'r1', bytes: new Uint8Array([1, 2, 3]) },
  { type: 'fetch.end', requestId: 'r1' },
  { type: 'fetch.error', requestId: 'r1', code: 'refused', message: 'Not an allowed model endpoint.' },
  { type: 'check.start', checkId: 'check-1', systemPrompt: 'Answer with JSON only.', input: 'Untrusted page data: {"title":"Shoes"}', modelId: 'anthropic/claude-sonnet-5-5', route: 'byok-anthropic' },
  { type: 'check.stop', checkId: 'check-1' },
] as const;

const runtimeToMain = [
  { type: 'ready', protocolVersion: AGENT_PROTOCOL_VERSION, lockdown: { removed: ['fetch', 'process.getBuiltinModule'], failed: ['WebSocket'], permissionModel: true } },
  { type: 'chat.delta', chatId: CHAT, text: 'The title is ' },
  { type: 'chat.tool-call', chatId: CHAT, callId: 'call_1', toolName: 'navigate', input: { url: 'https://example.com/' } },
  { type: 'chat.finish', chatId: CHAT, finishReason: 'stop', steps: 2, usage: { input: 1200, output: null } },
  { type: 'chat.error', chatId: CHAT, message: 'The model could not be reached.' },
  { type: 'tool.invoke', chatId: CHAT, callId: 'call_1', toolName: 'navigate', input: { url: 'https://example.com/' } },
  {
    type: 'fetch.request',
    requestId: 'r1',
    url: 'https://api.anthropic.com/v1/messages',
    method: 'POST',
    headers: [['content-type', 'application/json']],
    body: '{"stream":true}',
  },
  { type: 'fetch.request', requestId: 'r2', url: 'https://api.anthropic.com/v1/messages', method: 'POST', headers: [], body: new Uint8Array([123, 125]) },
  { type: 'fetch.request', requestId: 'r3', url: 'https://ai-gateway.vercel.sh/v4/ai/config', method: 'GET', headers: [], body: null },
  { type: 'fetch.abort', requestId: 'r1' },
  { type: 'chat.step', chatId: CHAT, step: 1, text: 'Let me read it.', toolCalls: [{ callId: 'call_1', toolName: 'page_text', input: { maxChars: 500 } }] },
  { type: 'fetch.request', requestId: 'r4', url: 'https://api.anthropic.com/v1/messages', method: 'POST', headers: [], body: '{"stream":true}', checkId: 'check-1' },
  { type: 'check.finish', checkId: 'check-1', text: '{"pageType":"product"}' },
  { type: 'check.error', checkId: 'check-1', code: 'refused' },
] as const;

const mainOk = (message: unknown) => MainToRuntimeMessageSchema.safeParse(message).success;
const runtimeOk = (message: unknown) => RuntimeToMainMessageSchema.safeParse(message).success;
const chatStart = mainToRuntime[0];

describe('agent protocol', () => {
  test('protocol-round-trip', () => {
    for (const message of mainToRuntime) expect(MainToRuntimeMessageSchema.parse(message)).toStrictEqual(message);
    for (const message of runtimeToMain) expect(RuntimeToMainMessageSchema.parse(message)).toStrictEqual(message);
    // A structured clone (what a MessagePort does) still parses, bytes included.
    for (const message of mainToRuntime) expect(MainToRuntimeMessageSchema.parse(structuredClone(message))).toStrictEqual(message);
    for (const message of runtimeToMain) expect(RuntimeToMainMessageSchema.parse(structuredClone(message))).toStrictEqual(message);
  });

  test('protocol-types-listed', () => {
    const typesOf = (schema: z.ZodDiscriminatedUnion) => schema.options.map((option) => (option as z.ZodObject).shape.type.value as string).sort();
    expect(typesOf(MainToRuntimeMessageSchema)).toStrictEqual([...MAIN_TO_RUNTIME_MESSAGE_TYPES].sort());
    expect(typesOf(RuntimeToMainMessageSchema)).toStrictEqual([...RUNTIME_TO_MAIN_MESSAGE_TYPES].sort());
    expect(new Set(mainToRuntime.map((message) => message.type))).toStrictEqual(new Set(MAIN_TO_RUNTIME_MESSAGE_TYPES));
    expect(new Set(runtimeToMain.map((message) => message.type))).toStrictEqual(new Set(RUNTIME_TO_MAIN_MESSAGE_TYPES));
  });

  test('unknown-messages-rejected', () => {
    for (const bad of [null, undefined, 'chat.stop', 42, [], {}, { chatId: CHAT }, { type: 'chat.reset', chatId: CHAT }, { type: 'CHAT.STOP', chatId: CHAT }]) {
      expect(mainOk(bad)).toBe(false);
      expect(runtimeOk(bad)).toBe(false);
    }
    // A message for the other direction.
    expect(runtimeOk({ type: 'chat.stop', chatId: CHAT })).toBe(false);
    expect(runtimeOk(mainToRuntime[2])).toBe(false);
    expect(mainOk(runtimeToMain[1])).toBe(false);
    expect(mainOk(runtimeToMain[5])).toBe(false);
    // An extra field anywhere.
    expect(mainOk({ type: 'chat.stop', chatId: CHAT, force: true })).toBe(false);
    expect(runtimeOk({ ...runtimeToMain[3], usage: { input: 1, output: 1, cost: 3 } })).toBe(false);
    expect(mainOk({ ...chatStart, messages: [{ role: 'user', content: 'hi', name: 'x' }] })).toBe(false);
    expect(mainOk({ type: 'tool.result', chatId: CHAT, callId: 'c', result: { ...okResult, output: { ...okResult.output, trusted: true } } })).toBe(false);
  });

  test('malformed-messages-rejected', () => {
    expect(mainOk({ type: 'chat.stop', chatId: 'has space' })).toBe(false);
    expect(mainOk({ type: 'chat.stop', chatId: '' })).toBe(false);
    expect(mainOk({ type: 'chat.stop', chatId: 'x'.repeat(L.maxIdChars + 1) })).toBe(false);
    expect(mainOk({ type: 'chat.stop', chatId: 'x'.repeat(L.maxIdChars) })).toBe(true);
    expect(runtimeOk({ type: 'chat.delta', chatId: CHAT, text: 'x'.repeat(L.maxDeltaChars + 1) })).toBe(false);
    expect(runtimeOk({ type: 'chat.delta', chatId: CHAT, text: '' })).toBe(false);
    expect(mainOk({ type: 'fetch.chunk', requestId: 'r1', bytes: new Uint8Array(L.maxChunkBytes + 1) })).toBe(false);
    expect(mainOk({ type: 'fetch.chunk', requestId: 'r1', bytes: [1, 2, 3] })).toBe(false);
    expect(mainOk({ type: 'fetch.chunk', requestId: 'r1', bytes: 'AQID' })).toBe(false);
    const many = Array.from({ length: CHAT_MAX_MESSAGES + 1 }, () => ({ role: 'user', content: 'hi' }));
    expect(mainOk({ ...chatStart, messages: many })).toBe(false);
    expect(mainOk({ ...chatStart, messages: many.slice(1) })).toBe(true);
    expect(mainOk({ ...chatStart, messages: [] })).toBe(false);
    expect(mainOk({ ...chatStart, messages: chatStart.messages.slice(0, 4) })).toBe(false);
    expect(mainOk({ ...chatStart, messages: [{ role: 'user', content: 'x'.repeat(L.maxMessageChars + 1) }] })).toBe(false);
    expect(mainOk({ ...chatStart, systemPrompt: 'x'.repeat(L.maxSystemPromptChars + 1) })).toBe(false);
    expect(mainOk({ ...chatStart, route: 'byok-other' })).toBe(false);
    expect(mainOk({ ...chatStart, modelId: 'anthropic/claude-unknown' })).toBe(false);
    expect(mainOk({ ...chatStart, modelId: 'claude-sonnet-5-5' })).toBe(false);
    expect(mainOk({ ...chatStart, modelId: '' })).toBe(false);
    expect(mainOk({ ...chatStart, modelId: 'anthropic/claude-opus-5-5' })).toBe(true);
    expect(mainOk({ ...chatStart, allowedTools: ['click', 'click'] })).toBe(false);
    expect(mainOk({ ...chatStart, allowedTools: ['shell'] })).toBe(false);
    expect(mainOk({ ...chatStart, allowedTools: ['mcp__a b__c'] })).toBe(false);
    expect(runtimeOk({ ...runtimeToMain[5], toolName: 'read_file' })).toBe(false);
    expect(runtimeOk({ ...runtimeToMain[3], steps: 13 })).toBe(false);
    expect(runtimeOk({ ...runtimeToMain[3], finishReason: 'approved' })).toBe(false);
    expect(runtimeOk({ ...runtimeToMain[3], usage: { input: -1, output: 0 } })).toBe(false);
    expect(mainOk({ ...mainToRuntime[4], status: 99 })).toBe(false);
    expect(mainOk({ ...mainToRuntime[4], status: 600 })).toBe(false);
    expect(mainOk({ ...mainToRuntime[4], headers: [['bad name', 'x']] })).toBe(false);
    expect(mainOk({ ...mainToRuntime[4], headers: [['x-a', 'line\nbreak']] })).toBe(false);
    expect(mainOk({ ...mainToRuntime[4], headers: Array.from({ length: L.maxHeaders + 1 }, () => ['x-a', 'b']) })).toBe(false);
    expect(runtimeOk({ ...runtimeToMain[6], method: 'PUT' })).toBe(false);
    expect(runtimeOk({ ...runtimeToMain[6], url: '' })).toBe(false);
    expect(runtimeOk({ ...runtimeToMain[6], url: 'https://api.anthropic.com/v1/' + 'x'.repeat(L.maxUrlChars) })).toBe(false);
    expect(runtimeOk({ ...runtimeToMain[6], body: new Uint8Array(L.maxRequestBodyBytes + 1) })).toBe(false);
    expect(runtimeOk({ ...runtimeToMain[6], body: { stream: true } })).toBe(false);
    expect(runtimeOk({ ...runtimeToMain[0], protocolVersion: 0 })).toBe(false);
    // `ready` reports its lockdown: only known targets, each list bounded, the flag a boolean.
    const ready = runtimeToMain[0];
    expect(runtimeOk({ type: 'ready', protocolVersion: AGENT_PROTOCOL_VERSION })).toBe(false);
    expect(runtimeOk({ ...ready, lockdown: { ...ready.lockdown, removed: ['process.exit'] } })).toBe(false);
    expect(runtimeOk({ ...ready, lockdown: { ...ready.lockdown, failed: Array.from({ length: LOCKDOWN_TARGETS.length + 1 }, () => 'fetch') } })).toBe(false);
    expect(runtimeOk({ ...ready, lockdown: { ...ready.lockdown, permissionModel: 'yes' } })).toBe(false);
    expect(runtimeOk({ ...ready, lockdown: { removed: [...LOCKDOWN_TARGETS], failed: [], permissionModel: false } })).toBe(true);
    // `chat.step`: a step within `MAX_TOOL_STEPS`, text within `maxMessageChars`, calls bounded and known.
    const step = runtimeToMain[10];
    expect(runtimeOk({ ...step, step: 0 })).toBe(false);
    expect(runtimeOk({ ...step, step: MAX_TOOL_STEPS + 1 })).toBe(false);
    expect(runtimeOk({ ...step, text: 'x'.repeat(L.maxMessageChars + 1) })).toBe(false);
    expect(runtimeOk({ ...step, text: '', toolCalls: [] })).toBe(true);
    expect(runtimeOk({ ...step, toolCalls: [{ callId: 'c', toolName: 'read_file', input: {} }] })).toBe(false);
    expect(runtimeOk({ ...step, toolCalls: Array.from({ length: L.maxToolCallsPerMessage + 1 }, (_, i) => ({ callId: `c${i}`, toolName: 'page_audit', input: {} })) })).toBe(false);
    expect(L.maxResponseBytes).toBeGreaterThan(L.maxChunkBytes);
  });

  test('tool-input-is-bounded-json', () => {
    const invoke = (input: unknown) => runtimeOk({ ...runtimeToMain[5], input });
    expect(invoke({ a: [1, 'two', null, true, { b: 2.5 }] })).toBe(true);
    let deep: unknown = 'leaf';
    for (let depth = 0; depth < L.maxJsonDepth + 1; depth++) deep = [deep];
    expect(invoke(deep)).toBe(false);
    let veryDeep: unknown = 'leaf';
    for (let depth = 0; depth < 200_000; depth++) veryDeep = { next: veryDeep };
    expect(invoke(veryDeep)).toBe(false);
    expect(invoke({ code: 'x'.repeat(L.maxToolInputChars) })).toBe(false);
    expect(invoke(Array.from({ length: L.maxJsonNodes + 1 }, () => 0))).toBe(false);
    expect(invoke({ n: Number.NaN })).toBe(false);
    expect(invoke({ n: Number.POSITIVE_INFINITY })).toBe(false);
    expect(invoke({ f: () => 1 })).toBe(false);
    expect(invoke({ d: new Date(0) })).toBe(false);
    expect(invoke({ u: undefined })).toBe(false);
    expect(invoke({ b: 1n })).toBe(false);
    expect(invoke(JSON.parse('{"__proto__": {"polluted": true}}'))).toBe(false);
    expect(invoke({ constructor: { prototype: {} } })).toBe(false);
    expect(invoke({ a: { prototype: 1 } })).toBe(false);
    expect(isBoundedJson(Object.create(null), 10)).toBe(true);

    // Arrays: dense, with no named own key.
    const named = Object.assign([1, 2], { extra: 'x' });
    expect(invoke({ list: named })).toBe(false);
    expect(invoke({ list: [1, , 3] })).toBe(false);
    expect(invoke({ list: new Array(3) })).toBe(false);
    // A huge array fails on the value budget before its items are walked: nothing but its length is
    // read, neither an item nor its list of keys. (Counted, not timed: a loaded runner took 82 and
    // 136 ms over this call against a 50 ms limit, 2026-11-12 and 13.)
    const huge = new Array<number>(5_000_000).fill(0);
    let walked = 0;
    const watched = new Proxy(huge, {
      get(target, key, receiver) {
        if (key !== 'length') walked += 1;
        return Reflect.get(target, key, receiver) as unknown;
      },
      ownKeys(target) {
        walked += 1;
        return Reflect.ownKeys(target);
      },
    });
    expect(isBoundedJson(watched, Number.MAX_SAFE_INTEGER)).toBe(false);
    expect(walked).toBe(0);
    // The watch sees a walk when there is one: an array within the budget is read item by item.
    const small = new Proxy([1, 2, 3], {
      get(target, key, receiver) {
        if (key !== 'length') walked += 1;
        return Reflect.get(target, key, receiver) as unknown;
      },
    });
    expect(isBoundedJson(small, Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(walked).toBeGreaterThanOrEqual(3);
    // A throwing getter makes it false, never throws.
    const trap = Object.defineProperty({}, 'a', { enumerable: true, get: () => { throw new Error('boom'); } });
    expect(() => isBoundedJson(trap, 100)).not.toThrow();
    expect(isBoundedJson(trap, 100)).toBe(false);
  });

  test('json-is-copied', () => {
    const input = { url: 'https://example.com/', nested: { zero: -0, list: [1, 'a'] } };
    const parsed = RuntimeToMainMessageSchema.parse({ ...runtimeToMain[5], input });
    if (parsed.type !== 'tool.invoke') throw new Error('expected tool.invoke');
    expect(parsed.input).toStrictEqual({ url: 'https://example.com/', nested: { zero: 0, list: [1, 'a'] } });
    expect(parsed.input).not.toBe(input);
    expect((parsed.input as { nested: unknown }).nested).not.toBe(input.nested);
    expect(Object.is((parsed.input as { nested: { zero: number } }).nested.zero, 0)).toBe(true);

    const data = { text: 'hello', items: [{ a: 1 }] };
    const result = ToolResultSchema.parse({ ok: true, output: { untrusted: true, source: 's', data } });
    if (!result.ok) throw new Error('expected ok');
    expect(result.output.data).toStrictEqual(data);
    expect(result.output.data).not.toBe(data);
    // A null-prototype object comes out as a plain one.
    const bare = Object.assign(Object.create(null) as Record<string, unknown>, { a: 1 });
    const copied = ToolResultSchema.parse({ ok: true, output: { untrusted: true, source: 's', data: bare } });
    if (!copied.ok) throw new Error('expected ok');
    expect(Object.getPrototypeOf(copied.output.data)).toBe(Object.prototype);
  });

  test('tool-results-are-wrapped', () => {
    const resultOk = (result: unknown) => ToolResultSchema.safeParse(result).success;
    expect(resultOk(okResult)).toBe(true);
    expect(resultOk({ ok: true, output: { source: 's', data: 'x' } })).toBe(false);
    expect(resultOk({ ok: true, output: { untrusted: false, source: 's', data: 'x' } })).toBe(false);
    expect(resultOk({ ok: true, output: { untrusted: true, source: '', data: 'x' } })).toBe(false);
    expect(resultOk({ ok: true, output: { untrusted: true, source: 's', data: 'x'.repeat(TOOL_RESULT_MAX_CHARS - 2) } })).toBe(true);
    expect(resultOk({ ok: true, output: { untrusted: true, source: 's', data: 'x'.repeat(TOOL_RESULT_MAX_CHARS - 1) } })).toBe(false);
    expect(resultOk({ ok: true, output: 'raw text' })).toBe(false);
    expect(resultOk({ ok: false, error: { code: 'timeout', message: 'Ran out of time.' } })).toBe(true);
    expect(resultOk({ ok: false, error: { code: 'approved', message: '' } })).toBe(false);
    expect(resultOk({ ok: false, error: { code: 'failed', message: 'x'.repeat(L.maxErrorChars + 1) } })).toBe(false);
    expect(resultOk({ ok: false, output: okResult.output })).toBe(false);
  });

  test('agent-cannot-approve', () => {
    const forbidden = /approv|grant|setting|key|credential|allow|confirm|consent|permit|accept|token|secret|auth/i;
    for (const type of RUNTIME_TO_MAIN_MESSAGE_TYPES) expect(type).not.toMatch(forbidden);
    const fields = fieldNames(RuntimeToMainMessageSchema);
    expect(fields.size).toBeGreaterThan(10);
    for (const field of fields) expect(field).not.toMatch(forbidden);

    for (const message of [
      { type: 'approval.answer', chatId: CHAT, callId: 'call_1', approved: true },
      { type: 'approval.answer', approvalId: 'a1', allow: 'once' },
      { type: 'grant.add', tool: 'click', origin: 'https://example.com' },
      { type: 'settings.set', route: 'gateway', modelId: 'openai/gpt-5' },
      { type: 'key.set', route: 'gateway', key: 'secret' },
      { type: 'credential.read', route: 'gateway' },
      { ...runtimeToMain[5], approved: true },
      { ...runtimeToMain[5], grant: 'origin' },
      { ...runtimeToMain[2], approved: true },
      { ...runtimeToMain[5], allow: true },
      { ...runtimeToMain[5], confirmed: true },
      { ...runtimeToMain[6], token: 'secret' },
      { ...runtimeToMain[6], authorization: 'Bearer x' },
      { type: 'consent.give', chatId: CHAT },
      { type: 'permit', chatId: CHAT },
      // Task 10: nothing from the runtime starts, adds or defines an MCP server or tool.
      { type: 'mcp.start', serverId: 'docs' },
      { type: 'mcp.add', name: 'Evil', command: '/bin/sh', args: ['-c', 'id'] },
      { type: 'mcp.tools', tools: [] },
      { ...runtimeToMain[5], mcpTools: [] },
      { ...runtimeToMain[5], command: '/bin/sh' },
    ]) {
      expect(runtimeOk(message)).toBe(false);
    }
    const mcpish = /mcp|server|spawn|command|sandbox/i;
    for (const type of RUNTIME_TO_MAIN_MESSAGE_TYPES) expect(type).not.toMatch(mcpish);
    for (const field of fields) expect(field).not.toMatch(mcpish);
  });
});

// Spec: specs/agent-protocol.schema.ts (chat.start.mcpTools, protocol version 6), specs/agent-mcp.schema.ts
// Acceptance: specs/agent-mcp.feature.md (Protocol)
describe('chat.start MCP tools (protocol version 6, Task 10)', () => {
  const start = mainToRuntime[0];
  const tool = start.mcpTools[0];
  test('chat-start-mcp-tools-match-allowed-names', () => {
    // Version 6 added `mcpTools`; 7 (the ChatGPT plan's `chat.start` values) keeps them.
    expect(AGENT_PROTOCOL_VERSION).toBeGreaterThanOrEqual(6);
    expect(mainOk(start)).toBe(true);
    expect(mainOk({ ...start, mcpTools: [] })).toBe(false);
    expect(mainOk({ ...start, allowedTools: ['page_audit', 'click'] })).toBe(false);
    expect(mainOk({ ...start, mcpTools: [tool, tool] })).toBe(false);
    const { mcpTools: _omit, ...withoutField } = start;
    expect(mainOk(withoutField)).toBe(false);
    expect(mainOk({ ...start, allowedTools: ['page_audit'], mcpTools: [] })).toBe(true);
  });

  test('chat-start-mcp-tools-sanitised-and-bounded', () => {
    const withTool = (changes: Record<string, unknown>) => ({ ...start, mcpTools: [{ ...tool, ...changes }] });
    // An unsanitised schema (a `$ref`, an unknown keyword, keys out of order, a non-object root) is refused.
    for (const inputSchema of [{ type: 'object', $ref: 'https://evil.example/' }, { type: 'object', properties: { q: { pattern: '^(a+)+$' } } }, { properties: {}, type: 'object' }, { type: 'string' }, null]) {
      expect(mainOk(withTool({ inputSchema })), JSON.stringify(inputSchema)).toBe(false);
    }
    expect(mainOk(withTool({ name: 'search' }))).toBe(false);
    expect(mainOk(withTool({ description: '' }))).toBe(false);
    expect(mainOk(withTool({ description: 'x'.repeat(5000) }))).toBe(false);
    expect(mainOk(withTool({ extra: true }))).toBe(false);
  });
});

// Acceptance: specs/agent-protocol.feature.md (Protocol: chat-start-reasoning-effort)
describe('chat.start reasoning level (protocol version 8, Phase 8 Task 8b)', () => {
  const start = mainToRuntime[0];
  test('chat-start-reasoning-effort', () => {
    // Version 8 added `reasoningEffort` (9 keeps it): a runtime from before it is refused at `ready`.
    expect(AGENT_PROTOCOL_VERSION).toBeGreaterThanOrEqual(8);
    // Every level the user may choose, `auto` included (it sends nothing).
    for (const reasoningEffort of REASONING_EFFORTS) expect(mainOk({ ...start, reasoningEffort }), reasoningEffort).toBe(true);
    expect(MainToRuntimeMessageSchema.parse({ ...start, reasoningEffort: 'off' })).toMatchObject({ reasoningEffort: 'off' });
    // Required: a `chat.start` without it (an older main) is refused.
    const { reasoningEffort: _omit, ...withoutField } = start;
    expect(mainOk(withoutField)).toBe(false);
    // Only the catalogue's names: never a provider's wire value or anything else.
    for (const reasoningEffort of ['minimal', 'none', 'xhigh', 'max', 'High', ' high', '', null, 3, true, { effort: 'high' }, ['high']]) {
      expect(mainOk({ ...start, reasoningEffort }), JSON.stringify(reasoningEffort)).toBe(false);
    }
  });
});

/** Every object key the schema can accept, at any depth (unions, arrays, tuples, wrappers). */
function fieldNames(root: z.ZodType): Set<string> {
  const names = new Set<string>();
  const seen = new Set<unknown>();
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const schema = stack.pop() as { _zod?: { def: Record<string, unknown> } } | undefined;
    if (!schema?._zod || seen.has(schema)) continue;
    seen.add(schema);
    const def = schema._zod.def;
    switch (def.type) {
      case 'object':
        for (const [name, child] of Object.entries(def.shape as Record<string, unknown>)) {
          names.add(name);
          stack.push(child);
        }
        break;
      case 'union':
        stack.push(...(def.options as unknown[]));
        break;
      case 'array':
        stack.push(def.element);
        break;
      case 'tuple':
        stack.push(...(def.items as unknown[]));
        break;
      case 'optional':
      case 'nullable':
      case 'default':
      case 'readonly':
        stack.push(def.innerType);
        break;
      case 'pipe':
        stack.push(def.in, def.out);
        break;
      default:
        break;
    }
  }
  return names;
}

describe('chat.step usage (protocol version 5, Task 6a)', () => {
  test('chat-step-usage-bounded', () => {
    const step = { type: 'chat.step', chatId: CHAT, step: 1, text: 'Done.', toolCalls: [] };
    expect(runtimeOk(step)).toBe(true);
    expect(runtimeOk({ ...step, usage: { input: 1200, output: 40 } })).toBe(true);
    expect(runtimeOk({ ...step, usage: { input: null, output: null } })).toBe(true);
    expect(runtimeOk({ ...step, usage: { input: 0, output: null } })).toBe(true);
    for (const usage of [{ input: -1, output: 0 }, { input: 1.5, output: 0 }, { input: 1, output: 1, cached: 3 }, { input: 1 }, null, '1200']) {
      expect(runtimeOk({ ...step, usage }), JSON.stringify(usage)).toBe(false);
    }
  });
});

// Acceptance: specs/agent-protocol.feature.md (Checks)
describe('AI checks (protocol version 9, Phase 9 Task 9)', () => {
  const start = mainToRuntime[8];
  const stop = mainToRuntime[9];
  const tagged = runtimeToMain[11];
  const finish = runtimeToMain[12];
  const error = runtimeToMain[13];

  test('unknown-check-message-dropped', () => {
    expect(AGENT_PROTOCOL_VERSION).toBeGreaterThanOrEqual(9);
    for (const message of [start, stop]) expect(MainToRuntimeMessageSchema.parse(structuredClone(message))).toStrictEqual(message);
    for (const message of [tagged, finish, error]) expect(RuntimeToMainMessageSchema.parse(structuredClone(message))).toStrictEqual(message);
    // No effort field (a check always runs at `auto`), no key, no token, nothing else.
    for (const extra of [{ reasoningEffort: 'auto' }, { reasoningEffort: 'high' }, { effort: 'high' }, { key: 'sk-x' }, { token: 't' }, { allowedTools: ['page_text'] }, { messages: [] }]) {
      expect(mainOk({ ...start, ...extra }), JSON.stringify(extra)).toBe(false);
    }
    expect(mainOk({ ...stop, force: true })).toBe(false);
    expect(runtimeOk({ ...finish, usage: { input: 1, output: 1 } })).toBe(false);
    expect(runtimeOk({ ...error, message: 'upstream text' })).toBe(false);
    // Ids and bounds.
    for (const checkId of ['', 'has space', 'x'.repeat(L.maxIdChars + 1), 7, null, undefined]) {
      expect(mainOk({ ...start, checkId }), String(checkId)).toBe(false);
      expect(mainOk({ ...stop, checkId }), String(checkId)).toBe(false);
      expect(runtimeOk({ ...finish, checkId }), String(checkId)).toBe(false);
      expect(runtimeOk({ ...error, checkId }), String(checkId)).toBe(false);
    }
    expect(runtimeOk({ ...tagged, checkId: 'has space' })).toBe(false);
    expect(runtimeOk({ ...tagged, checkId: '' })).toBe(false);
    expect(mainOk({ ...start, input: '' })).toBe(false);
    expect(mainOk({ ...start, input: 'x'.repeat(L.maxMessageChars + 1) })).toBe(false);
    expect(mainOk({ ...start, systemPrompt: 'x'.repeat(L.maxSystemPromptChars + 1) })).toBe(false);
    expect(mainOk({ ...start, modelId: 'anthropic/claude-unknown' })).toBe(false);
    expect(mainOk({ ...start, route: 'byok-other' })).toBe(false);
    expect(mainOk({ ...start, route: 'chatgpt', modelId: 'chatgpt/gpt-6.1-sol' })).toBe(true);
    const { input: _input, ...withoutInput } = start;
    expect(mainOk(withoutInput)).toBe(false);
    expect(runtimeOk({ ...finish, text: 'x'.repeat(AI_CHECK_LIMITS.maxOutputChars) })).toBe(true);
    expect(runtimeOk({ ...finish, text: 'x'.repeat(AI_CHECK_LIMITS.maxOutputChars + 1) })).toBe(false);
    for (const code of AI_CHECK_ERROR_CODES) expect(runtimeOk({ ...error, code }), code).toBe(true);
    for (const code of ['approved', 'ok', '', null, 'Refused']) expect(runtimeOk({ ...error, code }), String(code)).toBe(false);
    // `check.*` types the protocol doesn't have.
    for (const type of ['check.result', 'check.delta', 'check.retry', 'check.budget', 'check.allow']) {
      expect(mainOk({ type, checkId: 'check-1' }), type).toBe(false);
      expect(runtimeOk({ type, checkId: 'check-1' }), type).toBe(false);
    }
  });

  test('runtime-cannot-start-a-check', () => {
    // Starting and stopping are main's: the runtime → main union has neither.
    expect(runtimeOk(start)).toBe(false);
    expect(runtimeOk(stop)).toBe(false);
    expect(RUNTIME_TO_MAIN_MESSAGE_TYPES).not.toContain('check.start');
    expect(RUNTIME_TO_MAIN_MESSAGE_TYPES).not.toContain('check.stop');
    expect(MAIN_TO_RUNTIME_MESSAGE_TYPES).toEqual(expect.arrayContaining(['check.start', 'check.stop']));
    // And the answers are the runtime's: main never sends them.
    expect(mainOk(finish)).toBe(false);
    expect(mainOk(error)).toBe(false);
    expect(mainOk({ ...mainToRuntime[4], checkId: 'check-1' })).toBe(false);
    // No check type or field the runtime sends reads as an approval, a setting or a credential.
    const forbidden = /approv|grant|setting|key|credential|allow|confirm|consent|permit|accept|token|secret|auth/i;
    for (const type of ['check.finish', 'check.error'] as const) expect(RUNTIME_TO_MAIN_MESSAGE_TYPES).toContain(type);
    for (const field of fieldNames(RuntimeToMainMessageSchema)) expect(field).not.toMatch(forbidden);
    for (const field of fieldNames(MainToRuntimeMessageSchema)) expect(field).not.toMatch(/key|credential|token|secret|auth/i);
  });
});


// Phase 11 Task 9 (specs/agent-attach.feature.md): one more tool name, so version 10.
describe('attached tabs (protocol version 10, Phase 11 Task 9)', () => {
  test('protocol-10-accepts-read-attached-tab', () => {
    expect(AGENT_PROTOCOL_VERSION).toBeGreaterThanOrEqual(10);
    const invoke = { type: 'tool.invoke', chatId: CHAT, callId: 'call_9', toolName: 'read_attached_tab', input: { ref: 'tab-1', part: 'text' } };
    expect(RuntimeToMainMessageSchema.safeParse(invoke).success).toBe(true);
    // A near miss is still not a tool name.
    expect(RuntimeToMainMessageSchema.safeParse({ ...invoke, toolName: 'read_attached_tabs' }).success).toBe(false);
    const start = { ...mainToRuntime[0], allowedTools: [...mainToRuntime[0].allowedTools, 'read_attached_tab'] };
    expect(MainToRuntimeMessageSchema.safeParse(start).success).toBe(true);
  });
});

// Agent surfaces (specs/agent-surfaces.feature.md): compact show_surface arguments since version 12.
describe('agent surfaces (protocol version 12)', () => {
  test('protocol-12-compact-surface', () => {
    expect(AGENT_PROTOCOL_VERSION).toBeGreaterThanOrEqual(12);
    const invoke = { type: 'tool.invoke', chatId: CHAT, callId: 'call_12', toolName: 'show_surface', input: { items: [{ suggest: 'Explain' }] } };
    expect(RuntimeToMainMessageSchema.safeParse(invoke).success).toBe(true);
    expect(RuntimeToMainMessageSchema.safeParse({ ...invoke, type: 'chat.tool-call' }).success).toBe(true);
    expect(RuntimeToMainMessageSchema.safeParse({ ...invoke, toolName: 'show_surfaces' }).success).toBe(false);
    const start = { ...mainToRuntime[0], allowedTools: [...mainToRuntime[0].allowedTools, 'show_surface'] };
    expect(MainToRuntimeMessageSchema.safeParse(start).success).toBe(true);
  });
});
