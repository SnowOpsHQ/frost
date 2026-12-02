// Spec: specs/agent-surfaces.schema.ts (ShowSurfaceInputSchema), specs/agent-surfaces.spec.ts (SURFACE_FIXTURE_INPUT),
// specs/agent-tools.spec.ts (show_surface) · Acceptance: specs/agent-surfaces.feature.md
// (`refused-call-posts-nothing`, `refused-by-the-schema`). Driven by MockLanguageModelV4 with scripted streams.
import type { LanguageModelV4CallOptions } from '@ai-sdk/provider';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { ToolResult } from '@app/specs/agent-protocol.schema';
import { SURFACE_FIXTURE_INPUT } from '@app/specs/agent-surfaces.spec';
import { chatStart, startHarness, stubNetworkGlobals, textStep, toolStep } from './harness';

type Json = Record<string, unknown>;

const fixture = (): { components: Json[]; data: Json } => JSON.parse(JSON.stringify(SURFACE_FIXTURE_INPUT)) as { components: Json[]; data: Json };
/** `input` with `component` added as the root's last child. */
function withComponentOn(input: ReturnType<typeof fixture>, component: Json) {
  (input.components[0]!['children'] as string[]).push(component['id'] as string);
  input.components.push(component);
  return input;
}
const withComponent = (component: Json) => withComponentOn(fixture(), component);
const shown: ToolResult = { ok: true, output: { untrusted: true, source: 'show_surface', data: { shown: true } } };

/** The tool results the model was given in a call's prompt. */
function toolOutputs(call: LanguageModelV4CallOptions | undefined) {
  return (call?.prompt ?? []).flatMap((message) => (message.role === 'tool' ? message.content.filter((part) => part.type === 'tool-result') : []));
}

describe('show_surface in the runtime', () => {
  beforeEach(stubNetworkGlobals);
  afterEach(() => vi.unstubAllGlobals());

  test('refused-call-posts-nothing: a valid surface is posted as tool.invoke', async () => {
    const model = new MockLanguageModelV4({ doStream: [toolStep('call-s', 'show_surface', SURFACE_FIXTURE_INPUT), textStep(['Here is the card.'])] });
    const h = startHarness({ modelFactory: () => model });
    h.send(chatStart({ allowedTools: ['page_audit', 'show_surface'] }));
    const invoke = await h.next('tool.invoke');
    expect(invoke).toEqual({ type: 'tool.invoke', chatId: 'chat-1', callId: 'call-s', toolName: 'show_surface', input: fixture() });
    h.send({ type: 'tool.result', chatId: 'chat-1', callId: 'call-s', result: shown });
    expect((await h.next('chat.finish')).finishReason).toBe('stop');
  });

  test('refused-call-posts-nothing: a call the schema refuses never posts tool.invoke', async () => {
    const tile = (extra: Json): Json => ({ id: 'extra', component: 'MetricTile', label: 'Score', value: '72', ...extra });
    const refused: [string, unknown][] = [
      ['an unknown component', withComponent({ id: 'extra', component: 'Image', url: 'https://example.com/a.png' })],
      ['an unknown property', withComponent(tile({ weight: 1 }))],
      ['a @call', withComponent(tile({ value: { '@call': 'formatNumber', args: { value: 72 } } }))],
      ['a fifth suggestion', [3, 4, 5].reduce((input, n) => withComponentOn(input, { id: `s${n}`, component: 'Suggestion', label: `Ask ${n}` }), fixture())],
      ['an unsafe label', withComponent({ id: 'extra', component: 'Suggestion', label: 'Explain‮this' })],
      ['a padded label', withComponent({ id: 'extra', component: 'Suggestion', label: ' Explain this' })],
    ];
    for (const [what, input] of refused) {
      const model = new MockLanguageModelV4({ doStream: [toolStep('call-bad', 'show_surface', input), textStep(['Let me fix that.'])] });
      const h = startHarness({ modelFactory: () => model });
      h.send(chatStart({ allowedTools: ['page_audit', 'show_surface'] }));
      const finish = await h.next('chat.finish');
      expect(finish.finishReason, what).toBe('stop');
      expect(h.of('tool.invoke'), what).toEqual([]);
      expect(h.of('chat.tool-call'), what).toEqual([]);
      // The model is told its input was invalid, by the SDK, and goes on.
      expect(model.doStreamCalls.length, what).toBe(2);
      expect(JSON.stringify(toolOutputs(model.doStreamCalls[1])), what).toMatch(/error/i);
    }
  });
});

