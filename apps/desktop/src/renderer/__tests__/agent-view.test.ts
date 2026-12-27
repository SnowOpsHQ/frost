// Spec: specs/agent-panel.spec.ts (AGENT_* words and layout, AGENT_MODEL_PROVIDER_LABELS, AGENT_REASONING_*), specs/agent-reasoning.spec.ts
// (MODEL_REASONING_SUPPORT, REASONING_EFFORTS), specs/agent-session.spec.ts
// (AgentState views, MODEL_CONTEXT_WINDOWS, EXECUTE_JS_APPROVAL_NOTE), specs/agent-tools.spec.ts (MODEL_PROVIDERS, byProvider)
// Acceptance: specs/agent-panel.feature.md (View model: reasoning-options-follow-the-model, reasoning-auto-only-explained), specs/skills.feature.md (skill-view-helpers)
// Phase 11 Task 8: specs/agent-data.spec.ts (chatTitleFromUser, chatSearchMatcher, chatSearchSnippet, CHAT_SEARCH_SNIPPET_CHARS,
// STORED_CHAT_TITLE_MAX_CHARS); acceptance specs/agent-data.feature.md (Chat history: chat-history-helpers)
import type { TabState } from '@app/specs/browser.spec';
import { describe, expect, test } from 'vitest';
import { CHAT_SEARCH_MAX_CHARS, CHAT_SEARCH_SCAN_MAX_CHARS, CHAT_SEARCH_SNIPPET_CHARS, chatSearchMatcher, chatSearchSnippet, chatTitleFromUser, STORED_CHAT_TITLE_MAX_CHARS } from '@app/specs/agent-data.spec';
import {
  AGENT_ANSWER_MESSAGES,
  AGENT_APPROVAL_WORDS,
  AGENT_KEY_PROTECTION_MESSAGES,
  AGENT_MCP_APPROVAL_NOTE,
  AGENT_MODEL_LABELS,
  AGENT_MODEL_PROVIDER_LABELS,
  AGENT_REASONING_HINT,
  AGENT_REASONING_LABELS,
  AGENT_REASONING_OPENAI_OFF_LABEL,
  AGENT_REASONING_UNAVAILABLE,
  AGENT_SET_KEY_MESSAGES,
  AGENT_CLI_WORDS,
  AGENT_EMPTY_FINDINGS,
  AGENT_LEAD_MAX_CHARS,
  AGENT_SETTINGS_WORDS,
  AGENT_SKILL_JOBS,
  AGENT_SKILL_OTHER_JOB,
  AGENT_TRACE_TITLES,
  AGENT_TOOL_STATUS_LABELS,
} from '@app/specs/agent-panel.spec';
import { CHATGPT_UI } from '@app/specs/agent-chatgpt.spec';
import { MODEL_REASONING_SUPPORT, REASONING_EFFORTS, type ReasoningEffort } from '@app/specs/agent-reasoning.spec';
import { CHAT_ENTRIES_MAX_CHARS, EXECUTE_JS_APPROVAL_NOTE, MODEL_CONTEXT_WINDOWS, type AgentSkillView } from '@app/specs/agent-session.spec';
import { ALLOWED_MODEL_IDS, byProvider, GATEWAY_ONLY_PROVIDERS, MODEL_PROVIDERS, routeModelId } from '@app/specs/agent-tools.spec';
import { BUILTIN_SKILL_CATEGORY, BUILTIN_SKILL_IDS, SKILL_CATEGORIES, SKILL_CATEGORY_LABELS, SKILL_SLOT_MAX_CHARS, SKILL_USER_GROUP_LABEL, SKILL_WARNINGS } from '@app/specs/skills.spec';
import { SKILLS } from './agent-fixtures';
import {
  approvalAddress,
  approvalTitle,
  chatDayGroups,
  chatRows,
  chatTimeFormatter,
  closingLead,
  emptyAuditModel,
  grantItems,
  grantSites,
  modelShortLabel,
  modelStepText,
  routeStep,
  skillJobGroups,
  stepsLine,
  pickedSkill,
  pickerSkills,
  skillDisplayName,
  skillDraftWarnings,
  skillOptionGroups,
  skillRequest,
  skillPage,
  skillTab,
  skillRunChatId,
  userMessageSkillLabel,
  answerMessage,
  approvalCardModel,
  canSend,
  chatHeading,
  chatListItems,
  chatsInView,
  snippetParts,
  composerKey,
  contextMeter,
  formatTokens,
  isAtBottom,
  isolationLine,
  keySlotsFor,
  modelForRoute,
  modelOptionGroups,
  modelOptions,
  protectionMessage,
  toggleBadge,
  reasoningChoice,
  reasoningSelect,
  runningChatId,
  setKeyMessage,
  setupChecklist,
  toolCardModel,
  visibleNotice,
  atMenuTrigger,
  attachmentName,
  withoutAtTrigger,
} from '../agent-view';
import { approval, card, jsApproval, setup, state } from './agent-fixtures';

describe('agent panel view model', () => {
  test('tool-card-status-and-tone', () => {
    const tones = { requested: 'pending', 'awaiting-approval': 'pending', running: 'running', done: 'ok', denied: 'denied', failed: 'failed', expired: 'expired' } as const;
    for (const [status, tone] of Object.entries(tones) as [keyof typeof tones, string][]) {
      const model = toolCardModel(card({ status }));
      expect(model.statusLabel).toBe(AGENT_TOOL_STATUS_LABELS[status]);
      expect(model.tone).toBe(tone);
    }
    // The output is kept exactly as main gave it (the component renders it as text).
    const markup = '"<img src=x onerror=alert(1)><b>bold</b>"';
    expect(toolCardModel(card({ outputPreview: markup })).output).toBe(markup);
    expect(toolCardModel(card({ outputPreview: null })).output).toBeNull();
    expect(toolCardModel(card({ toolName: 'mcp__docs__search' })).untrusted).toBe(true);
    expect(toolCardModel(card()).untrusted).toBe(false);
  });

  test('approval-titles-per-tool', () => {
    // "This tab" only when the asking chat works in the tab on screen; else the chat's tab.
    const chats = [{ id: approval().chatId, title: 'Shop', tabId: 3 }];
    const titleIn = (id: number) => approvalCardModel({ request: approval(), queued: 0 }, { activeChatId: null, chats, tab: { id, url: 'https://www.example.com/a' } }).title;
    expect(titleIn(3)).toBe(AGENT_APPROVAL_WORDS.openAddress);
    expect(titleIn(4)).toBe(AGENT_APPROVAL_WORDS.openAddressElsewhere);
    expect(approvalCardModel({ request: approval(), queued: 0 }).title).toBe(AGENT_APPROVAL_WORDS.openAddressElsewhere);
    // An address the parser can't read is not taken apart: the title falls back to what main says of it.
    expect(approvalCardModel({ request: approval({ input: '{"url":"not an address"}' }), queued: 0 })).toMatchObject({ title: 'Allow navigation to https://next.example.com?', address: null, inputFolds: false, destination: 'not an address' });
    expect(approvalCardModel({ request: approval({ toolName: 'click', label: 'Click something on this page', origin: 'https://www.example.com', pageUrl: 'https://www.example.com/a' }), queued: 0 }).title).toBe('Allow click on https://www.example.com/a?');
    expect(approvalCardModel({ request: jsApproval(), queued: 0 }).title).toBe('Run this JavaScript on https://www.example.com/a?');
    const mcp = approvalCardModel({ request: approval({ toolName: 'mcp__docs__search', label: 'Untrusted tool from Docs', risk: 'external', origin: null, pageUrl: null, grantable: false }), queued: 0 });
    expect(mcp.title).toBe('Untrusted tool from Docs: allow "search"?');
    expect(mcp.label).toBe('Untrusted tool from Docs');
    expect(mcp.showAlways).toBe(false);
    expect(mcp.untrusted).toBe(true);
    expect(mcp.note).toBe(AGENT_MCP_APPROVAL_NOTE);
    const read = approvalCardModel({ request: approval({ toolName: 'page_text', label: "Read this page's visible text", risk: 'read', pageUrl: 'https://www.example.com/a' }), queued: 0 });
    expect(read.title).toBe(`Allow "Read this page's visible text" on https://www.example.com/a?`);
  });

  test('approval-names-the-site-of-every-page-tool', () => {
    const site = (changes: Parameters<typeof approval>[0]) => approvalCardModel({ request: approval(changes), queued: 0 }).site;
    expect(site({})).toEqual({ name: 'next.example.com', sameSite: null, secure: true });
    expect(site({ toolName: 'click', label: 'Click', input: '{}', origin: 'http://www.example.com:8080', pageUrl: 'http://www.example.com:8080/a' })).toEqual({ name: 'www.example.com:8080', sameSite: null, secure: false });
    expect(site({ toolName: 'click', label: 'Click', input: '{}', origin: 'https://www.example.com', pageUrl: null })).toEqual({ name: 'www.example.com', sameSite: null, secure: true });
    // No page, or an address that can't be read: no site is claimed.
    expect(site({ toolName: 'mcp__docs__search', risk: 'external', origin: null, pageUrl: null, input: '{}' })).toBeNull();
    expect(site({ input: '{"url":"not an address"}' })).toBeNull();
  });

  test('approval-card-shows-whole-input-and-code', () => {
    const nav = approvalCardModel({ request: approval(), queued: 2 });
    expect(nav.input).toBe('{"url":"https://next.example.com/b"}');
    expect(nav.code).toBeNull();
    expect(nav.queuedText).toBe('2 more waiting');
    expect(nav.showAlways).toBe(true);
    const code = 'const n = document.links.length;\nn * 2';
    const js = approvalCardModel({ request: jsApproval(code), queued: 0 });
    expect(js.code).toBe(code);
    // The code block shows the whole input already.
    expect(js.input).toBeNull();
    expect(js.note).toBe(EXECUTE_JS_APPROVAL_NOTE);
    expect(js.showAlways).toBe(false);
    expect(js.queuedText).toBeNull();
    // An input with more than the code is shown too.
    expect(approvalCardModel({ request: { ...jsApproval(code), input: JSON.stringify({ code, extra: 1 }) }, queued: 0 }).input).toContain('extra');
  });

  test('approval-names-destination-and-asking-chat', () => {
    expect(approvalCardModel({ request: approval(), queued: 0 }).destination).toBe('https://next.example.com/b');
    expect(approvalCardModel({ request: jsApproval(), queued: 0 }).destination).toBeNull();
    const chatId = approval().chatId;
    const chats = [{ id: chatId, title: 'Audit the shop', tabId: 1 }, { id: 'other', title: 'Other', tabId: 1 }];
    // On screen: not named. Another chat asking: named by its title.
    expect(approvalCardModel({ request: approval(), queued: 0 }, { activeChatId: chatId, chats, tab: null }).askingChat).toBeNull();
    expect(approvalCardModel({ request: approval(), queued: 0 }, { activeChatId: 'other', chats, tab: null }).askingChat).toBe('Audit the shop');
    expect(approvalCardModel({ request: approval(), queued: 0 }, { activeChatId: null, chats: [], tab: null }).askingChat).toBe('another chat');
  });

  test('approval-address-is-parsed', () => {
    const page = 'https://www.example.com/a';
    expect(approvalAddress('https://next.example.com/b?q=1#top', page)).toEqual({
      before: 'https://',
      host: 'next.example.com',
      after: '/b?q=1#top',
      site: 'next.example.com',
      sameSite: false,
      secure: true,
      path: '/b',
      data: '?q=1 #top',
    });
    expect(approvalAddress('https://www.example.com', page)).toMatchObject({ host: 'www.example.com', after: '', sameSite: true, path: '/', data: null });
    // The parts put together are always the address as asked for.
    for (const url of ['https://next.example.com/b', 'HTTPS://WWW.Example.com/A', 'https://good.example@evil.example/x', 'https:\\evil.example', 'https://例え.jp/', 'http://127.0.0.1:8080/']) {
      const address = approvalAddress(url, page)!;
      expect(address.before + address.host + address.after).toBe(url);
    }
    // A sign-in name dressed as a site: the real host is the Site, the name is data, and nothing is emphasised.
    expect(approvalAddress('https://www.example.com@evil.example/login', page)).toMatchObject({ host: '', site: 'evil.example', sameSite: false, data: 'www.example.com@' });
    expect(approvalAddress('https://user:secret@www.example.com/', page)).toMatchObject({ host: '', sameSite: true, data: 'user:secret@' });
    // A longer host that starts like the page's, another subdomain and another port are other sites.
    expect(approvalAddress('https://www.example.com.evil.example/', page)).toMatchObject({ host: 'www.example.com.evil.example', sameSite: false });
    expect(approvalAddress('https://example.com/', page)).toMatchObject({ sameSite: false });
    expect(approvalAddress('https://www.example.com:8443/', page)).toMatchObject({ site: 'www.example.com:8443', sameSite: false });
    // An international host reads as the browser reads it, never as a look-alike.
    expect(approvalAddress('https://ехample.com/', page)).toMatchObject({ host: '', site: expect.stringMatching(/^xn--ample-\w+\.com$/), sameSite: false });
    // One host over another scheme is another site, whichever way round.
    expect(approvalAddress('http://www.example.com/', page)).toMatchObject({ secure: false, site: 'www.example.com', sameSite: false });
    expect(approvalAddress('https://www.example.com/', 'http://www.example.com/a')).toMatchObject({ secure: true, sameSite: false });
    // A default port written out is the same site; an international spelling of it still names it in punycode.
    expect(approvalAddress('https://www.example.com:443/', page)).toMatchObject({ site: 'www.example.com', sameSite: true });
    expect(approvalAddress('https://例え.jp/b', 'https://例え.jp/a')).toMatchObject({ host: '', site: 'xn--r8jz45g.jp', sameSite: true });
    // No page, or one that can't be read: nothing is claimed about it.
    expect(approvalAddress('https://a.example/', null)?.sameSite).toBeNull();
    expect(approvalAddress('https://a.example/', 'about:blank')?.sameSite).toBeNull();
    expect(approvalAddress('https://a.example/', 'file:///tmp/a.html')?.sameSite).toBeNull();
    expect(approvalAddress('nonsense', page)).toBeNull();
    expect(approvalAddress(null, page)).toBeNull();
    // The card compares it with the page on screen (main's request names none), only when the asking chat works there.
    const asked = (tab: { id: number; url: string } | null, url = 'https://next.example.com/b') =>
      approvalCardModel({ request: approval({ input: JSON.stringify({ url }) }), queued: 0 }, { activeChatId: null, chats: [{ id: approval().chatId, title: 'Shop', tabId: 3 }], tab });
    expect(asked({ id: 3, url: page })).toMatchObject({ address: { sameSite: false }, pageUrl: page });
    expect(asked({ id: 3, url: page }, 'https://www.example.com/c')).toMatchObject({ address: { sameSite: true }, pageUrl: null });
    expect(asked({ id: 4, url: page })).toMatchObject({ address: { sameSite: null }, pageUrl: null });
    expect(asked(null)).toMatchObject({ address: { sameSite: null }, pageUrl: null });
    expect(asked({ id: 3, url: '' })).toMatchObject({ address: { sameSite: null }, pageUrl: null });
    // The exact input folds only when it is the address and nothing else.
    const folds = (input: string) => approvalCardModel({ request: approval({ input }), queued: 0 }).inputFolds;
    expect(folds('{"url":"https://next.example.com/b"}')).toBe(true);
    expect(folds('{"url":"https://next.example.com/b","extra":1}')).toBe(false);
    expect(approvalCardModel({ request: jsApproval(), queued: 0 }).inputFolds).toBe(false);
    expect(approvalCardModel({ request: approval({ toolName: 'click', label: 'Click', input: '{"url":"https://a.example/"}' }), queued: 0 }).inputFolds).toBe(false);
  });

  test('always-allow-only-when-grantable', () => {
    expect(approvalCardModel({ request: approval({ grantable: false }), queued: 0 }).showAlways).toBe(false);
    expect(approvalCardModel({ request: approval({ grantable: true }), queued: 0 }).showAlways).toBe(true);
  });

  test('answer-messages', () => {
    expect(answerMessage('answered')).toBeNull();
    expect(answerMessage('granted')).toBeNull();
    expect(answerMessage('unknown')).toBe(AGENT_ANSWER_MESSAGES.unknown);
    expect(answerMessage('not-grantable')).toBe(AGENT_ANSWER_MESSAGES['not-grantable']);
    expect(answerMessage('invalid')).toBe(AGENT_ANSWER_MESSAGES.invalid);
  });

  test('context-meter', () => {
    expect(contextMeter(null)).toBeNull();
    expect(contextMeter({ contextTokens: null, contextWindow: 1_000_000 })).toBeNull();
    expect(contextMeter({ contextTokens: 12_345, contextWindow: 1_000_000 })).toEqual({ tokens: 12_345, window: 1_000_000, percent: 1, text: '12.3k of 1M tokens (1%)', short: '1% used', level: 'ok' });
    expect(contextMeter({ contextTokens: 800_000, contextWindow: 1_000_000 })?.level).toBe('high');
    expect(contextMeter({ contextTokens: 2_000_000, contextWindow: 1_000_000 })).toMatchObject({ percent: 100, level: 'full' });
    // No published window: tokens only, no percentage.
    expect(contextMeter({ contextTokens: 950, contextWindow: null })).toEqual({ tokens: 950, window: null, percent: null, text: '950 tokens in context', short: '950 tokens', level: 'ok' });
    expect(formatTokens(1_250_000)).toBe('1.25M');
    expect(formatTokens(123_456)).toBe('123k');
    // Every allowed model has an entry (a number or null).
    for (const id of ALLOWED_MODEL_IDS) expect(MODEL_CONTEXT_WINDOWS[id] === null || MODEL_CONTEXT_WINDOWS[id]! > 0).toBe(true);
  });

  test('setup-checklist-and-protection-wording', () => {
    expect(protectionMessage({ protection: 'os' })).toBe('Stored in your system keychain');
    expect(protectionMessage({ protection: 'weak' })).toBe("No system keychain is available, so frost can't store a key here");
    expect(protectionMessage({ protection: 'unavailable' })).toBe(AGENT_KEY_PROTECTION_MESSAGES.unavailable);
    const items = setupChecklist(setup({ route: 'byok-anthropic', keys: { anthropic: true, openai: false, gateway: false }, ready: true }));
    expect(items.map((i) => i.id)).toEqual(['route', 'model', 'key', 'keychain', 'isolation']);
    expect(items.find((i) => i.id === 'key')).toMatchObject({ label: 'Anthropic API key', value: 'Key saved', ok: true });
    const missing = setupChecklist(setup({ protection: 'weak' }));
    expect(missing.find((i) => i.id === 'key')).toMatchObject({ label: 'AI Gateway key', value: 'No key', ok: false });
    expect(missing.find((i) => i.id === 'keychain')?.ok).toBe(false);
    // The checklist never carries a key: only booleans reach it.
    expect(JSON.stringify(items)).not.toMatch(/sk-|key-[a-z0-9]{8}/);
  });

  test('set-key-messages', () => {
    expect(setKeyMessage('stored')).toBe(AGENT_SET_KEY_MESSAGES.stored);
    expect(setKeyMessage('no-keychain')).toBe("No system keychain is available, so frost can't store a key here.");
    expect(setKeyMessage('invalid')).toBe(AGENT_SET_KEY_MESSAGES.invalid);
    expect(setKeyMessage('failed')).toBe(AGENT_SET_KEY_MESSAGES.failed);
  });

  test('isolation-wording-is-honest', () => {
    expect(isolationLine(setup())).toBe('Agent process: network functions removed. File sandbox: not in effect');
    expect(isolationLine(setup({ isolation: { networkGlobalsRemoved: true, fileSandbox: true, note: '' } }))).toBe('Agent process: network functions removed. File sandbox: in effect');
    expect(isolationLine(setup({ isolation: { networkGlobalsRemoved: false, fileSandbox: false, note: '' } }))).toBe('Agent process: some network functions could not be removed. File sandbox: not in effect');
    expect(isolationLine(setup({ runtime: { status: 'stopped', lastFailure: null }, isolation: { networkGlobalsRemoved: false, fileSandbox: false, note: '' } }))).toMatch(/not started yet/);
    // Never claims a sandbox that isn't there.
    expect(isolationLine(setup())).not.toMatch(/sandboxed|file access limited|network access/);
  });

  test('model-and-route-options', () => {
    expect(modelOptions(setup({ allowedModels: ['openai/gpt-5', 'openai/gpt-5-mini'] })).map((o) => o.label)).toEqual(['GPT-5', 'GPT-5 mini']);
    expect(modelForRoute('byok-openai', 'anthropic/claude-sonnet-5-5')).toBe('openai/gpt-5');
    expect(modelForRoute('gateway', 'openai/gpt-5-mini')).toBe('openai/gpt-5-mini');
    expect(modelForRoute('byok-anthropic', 'anthropic/claude-opus-5-5')).toBe('anthropic/claude-opus-5-5');
    expect(keySlotsFor('byok-openai')).toEqual(['openai', 'anthropic', 'gateway']);
  });

  test('model-options-grouped-by-provider', () => {
    // The gateway serves every catalogue model: one group per provider, in `MODEL_PROVIDERS` order.
    const gateway = setup({ allowedModels: [...ALLOWED_MODEL_IDS] });
    const groups = modelOptionGroups(gateway);
    expect(groups.map((group) => group.label)).toEqual(MODEL_PROVIDERS.map((provider) => AGENT_MODEL_PROVIDER_LABELS[provider]));
    MODEL_PROVIDERS.forEach((provider, i) => {
      expect(groups[i]!.options).toEqual(ALLOWED_MODEL_IDS.filter(byProvider(provider)).map((id) => ({ value: id, label: AGENT_MODEL_LABELS[id] })));
    });
    // The same choices as the flat list, each once.
    expect(groups.flatMap((group) => group.options)).toEqual(modelOptions(gateway));
    // A key route: only its provider's group, so no Gemini or Grok model is offered there.
    for (const route of ['byok-anthropic', 'byok-openai'] as const) {
      const keyRoute = modelOptionGroups(setup({ route, allowedModels: ALLOWED_MODEL_IDS.filter((id) => routeModelId(route, id) !== null) }));
      expect(keyRoute.map((group) => group.label), route).toEqual([AGENT_MODEL_PROVIDER_LABELS[route === 'byok-anthropic' ? 'anthropic' : 'openai']]);
      for (const provider of GATEWAY_ONLY_PROVIDERS) {
        for (const id of ALLOWED_MODEL_IDS.filter(byProvider(provider))) {
          expect(keyRoute.flatMap((group) => group.options).some((option) => option.value === id), `${route} ${id}`).toBe(false);
          // Switching to a key route from a Gemini or Grok model picks the route's first model.
          expect(modelForRoute(route, id)).toBe(ALLOWED_MODEL_IDS.find((other) => routeModelId(route, other) !== null));
        }
      }
    }
    // A gateway-only model stays chosen on the gateway.
    for (const provider of GATEWAY_ONLY_PROVIDERS) for (const id of ALLOWED_MODEL_IDS.filter(byProvider(provider))) expect(modelForRoute('gateway', id)).toBe(id);
    // The ChatGPT plan's models: one unlabelled group, by the account's names, in its order.
    const models = [
      { id: 'chatgpt/gpt-5.5' as const, label: 'GPT-5.5' },
      { id: 'chatgpt/gpt-5.5-mini' as const, label: 'GPT-5.5 mini' },
    ];
    const plan = setup({ route: 'chatgpt', modelId: models[0]!.id, allowedModels: models.map((model) => model.id), chatgpt: { ...setup().chatgpt, models } });
    expect(modelOptionGroups(plan)).toEqual([{ label: null, options: [{ value: 'chatgpt/gpt-5.5', label: 'GPT-5.5' }, { value: 'chatgpt/gpt-5.5-mini', label: 'GPT-5.5 mini' }] }]);
    // Nothing to choose: no group at all.
    expect(modelOptionGroups(setup({ allowedModels: [] }))).toEqual([]);
  });

  test('reasoning-options-follow-the-model', () => {
    const view = (modelId: (typeof ALLOWED_MODEL_IDS)[number], effort: ReasoningEffort = 'auto') =>
      reasoningSelect(setup({ modelId, reasoning: { effort, levels: MODEL_REASONING_SUPPORT[modelId] } }));
    // Exactly the levels main offers for the model, in its order, by the spec's words.
    expect(view('anthropic/claude-sonnet-5-5').options).toEqual([
      { value: 'auto', label: AGENT_REASONING_LABELS.auto },
      { value: 'low', label: 'Low' },
      { value: 'medium', label: 'Medium' },
      { value: 'high', label: 'High' },
    ]);
    expect(AGENT_REASONING_LABELS.auto).toBe("Auto (the model's default)");
    // Gemini 3.8 Flash has no Medium; Gemini 4 Argon does.
    expect(view('google/gemini-3.8-flash').options.map((option) => option.value)).toEqual(['auto', 'low', 'high']);
    expect(view('google/gemini-4-argon').options.map((option) => option.value)).toEqual(['auto', 'low', 'medium', 'high']);
    // On OpenAI models Off reads "Minimal"; on every other provider that offers it, "Off".
    expect(AGENT_REASONING_OPENAI_OFF_LABEL).toBe('Minimal');
    expect(view('openai/gpt-5').options.map((option) => option.label)).toEqual([AGENT_REASONING_LABELS.auto, 'Minimal', 'Low', 'Medium', 'High']);
    expect(view('openai/gpt-5-mini').options.find((option) => option.value === 'off')!.label).toBe('Minimal');
    expect(reasoningSelect(setup({ modelId: 'google/gemini-4-argon', reasoning: { effort: 'off', levels: ['auto', 'off', 'low'] } })).options.find((option) => option.value === 'off')!.label).toBe('Off');
    // The select shows the level in effect, which main has already reduced to Auto where the stored one does not apply.
    expect(view('anthropic/claude-opus-5-5', 'high').value).toBe('high');
    expect(view('spacexai/grok-4.7').value).toBe('auto');
    // Switching the model changes the offered levels at once: they are read from the new setup.
    const before = reasoningSelect(setup({ modelId: 'openai/gpt-5', reasoning: { effort: 'off', levels: MODEL_REASONING_SUPPORT['openai/gpt-5'] } }));
    const after = reasoningSelect(setup({ modelId: 'anthropic/claude-sonnet-5-5', reasoning: { effort: 'auto', levels: MODEL_REASONING_SUPPORT['anthropic/claude-sonnet-5-5'] } }));
    expect(before.options.map((option) => option.value)).toContain('off');
    expect(after.options.map((option) => option.value)).not.toContain('off');
    expect(after.value).toBe('auto');
    // A level the setup lists the select does not hold reads Auto; a setup with no levels offers Auto alone.
    expect(reasoningSelect(setup({ reasoning: { effort: 'high', levels: ['auto', 'low'] } })).value).toBe('auto');
    expect(reasoningSelect(setup({ reasoning: { effort: 'auto', levels: [] } })).options).toEqual([{ value: 'auto', label: AGENT_REASONING_LABELS.auto }]);
    // The hint is one line about cost, always the same.
    expect(AGENT_REASONING_HINT).toBe("Higher levels are slower and use more of your key's or plan's allowance.");
    expect(AGENT_REASONING_HINT).not.toContain('\n');
    expect(view('anthropic/claude-sonnet-5-5').hint).toBe(AGENT_REASONING_HINT);
    // A choice is one of the levels and nothing else: not a label, a provider's value or another case.
    for (const level of REASONING_EFFORTS) expect(reasoningChoice(level)).toBe(level);
    for (const value of ['', 'Auto', 'minimal', 'Minimal', 'max', 'xhigh', 'Low ', "Auto (the model's default)"]) expect(reasoningChoice(value), value).toBeNull();
  });

  test('reasoning-auto-only-explained', () => {
    // A model that offers only Auto (a Grok model; a ChatGPT model with no advertised levels): disabled, with the reason.
    for (const modelId of ['spacexai/grok-4.7', 'spacexai/grok-4.20-non-reasoning'] as const) {
      const only = reasoningSelect(setup({ modelId, reasoning: { effort: 'auto', levels: MODEL_REASONING_SUPPORT[modelId] } }));
      expect(only.disabled, modelId).toBe(true);
      expect(only.value).toBe('auto');
      expect(only.options).toEqual([{ value: 'auto', label: AGENT_REASONING_LABELS.auto }]);
      expect(only.unavailable).toBe(AGENT_REASONING_UNAVAILABLE);
    }
    const plan = reasoningSelect(setup({ route: 'chatgpt', modelId: 'chatgpt/gpt-5.5', reasoning: { effort: 'auto', levels: ['auto'] } }));
    expect(plan.disabled).toBe(true);
    expect(plan.unavailable).toBe(AGENT_REASONING_UNAVAILABLE);
    // Any model with a level to choose: enabled, and no reason said.
    const choosable = reasoningSelect(setup());
    expect(choosable.disabled).toBe(false);
    expect(choosable.unavailable).toBeNull();
    expect(AGENT_REASONING_UNAVAILABLE).toMatch(/\.$/);
  });

  test('composer-keys', () => {
    expect(composerKey({ key: 'Enter', shiftKey: false })).toBe('send');
    expect(composerKey({ key: 'Enter', shiftKey: true })).toBeNull();
    expect(composerKey({ key: 'Enter', shiftKey: false, isComposing: true })).toBeNull();
    expect(composerKey({ key: 'a', shiftKey: false })).toBeNull();
    expect(canSend('hi', false, false)).toBe(true);
    expect(canSend('  ', false, false)).toBe(false);
    expect(canSend('hi', true, false)).toBe(false);
    expect(canSend('hi', false, true)).toBe(false);
  });

  test('chat-helpers', () => {
    expect(isAtBottom({ scrollTop: 476, scrollHeight: 1000, clientHeight: 500 })).toBe(true);
    expect(isAtBottom({ scrollTop: 300, scrollHeight: 1000, clientHeight: 500 })).toBe(false);
    const chats = [
      { id: 'a', title: 'First', tabId: 1, updatedAt: 2, running: true, archived: false },
      { id: 'b', title: ' ', tabId: 1, updatedAt: 1, running: false, archived: true, match: { snippet: 'tea', start: 0, length: 3 } },
    ];
    expect(chatListItems(chats, 'b')).toEqual([
      { id: 'a', title: 'First', selected: false, running: true, archived: false, updatedAt: 2 },
      { id: 'b', title: 'Untitled chat', selected: true, running: false, archived: true, updatedAt: 1, match: { snippet: 'tea', start: 0, length: 3 } },
    ]);
    expect(runningChatId(state({ chats }))).toBe('a');
    expect(runningChatId(state())).toBeNull();
    expect(chatHeading(null)).toBe('New chat');
    expect(visibleNotice({ kind: 'busy', message: 'm', seq: 3 }, 2)).not.toBeNull();
    expect(visibleNotice({ kind: 'busy', message: 'm', seq: 3 }, 3)).toBeNull();
    expect(toggleBadge(null)).toBeNull();
    expect(toggleBadge(state({ running: true }))).toBe('running');
    expect(toggleBadge(state({ running: true, approval: { request: approval(), queued: 0 } }))).toBe('approval');
  });

  test('reply-rows-and-lead', () => {
    type Message = Parameters<typeof chatRows>[0][number];
    type Reply = Extract<Message, { kind: 'assistant' }>;
    const user = (id: string): Message => ({ kind: 'user', id, text: 'Q' });
    const reply = (id: string, text: string, changes: Partial<Reply> = {}): Reply => ({ kind: 'assistant', id, text, tools: [], streaming: false, finished: true, ...changes });
    const drew = reply('a1', 'Reading the audit.', { tools: [card({ callId: 's', toolName: 'show_surface', surface: { surfaceId: 's', items: [] } })] });
    const rows = chatRows([user('u1'), drew, reply('a2', 'Fix the title first.'), user('u2'), reply('a3', 'Yes.')]);
    expect(rows.map((row) => (row.kind === 'user' ? row.message.id : row.messages.map((message) => message.id)))).toEqual(['u1', ['a1', 'a2'], 'u2', ['a3']]);
    expect(rows.map((row) => row.index)).toEqual([0, 1, 3, 4]);

    const last = reply('a2', 'Fix the title first.');
    expect(closingLead([drew, last])).toBe(last);
    // Not when nothing says the turn finished: stopped, failed, cut off, or a chat stored before that was kept.
    const { finished: _finished, ...cutOff } = last;
    expect(closingLead([drew, cutOff])).toBeNull();
    // Never while it is still being written, nor when it is not the reply's last word.
    expect(closingLead([drew, { ...last, streaming: true }])).toBeNull();
    expect(closingLead([drew, last, reply('a4', 'More.', { tools: [card()] })])).toBeNull();
    // No card drawn before it, or one that was refused: the words keep their place.
    expect(closingLead([last])).toBeNull();
    expect(closingLead([reply('a1', 'x', { tools: [card()] }), last])).toBeNull();
    // One short plain line only.
    for (const text of ['', 'a'.repeat(AGENT_LEAD_MAX_CHARS + 1), 'Two\nlines', '# Heading', '- item', '1. item', '> quote', '| a | b |', '```js', '<b>x</b>']) {
      expect(closingLead([drew, reply('a2', text)]), text).toBeNull();
    }
    expect(closingLead([drew, reply('a2', 'a'.repeat(AGENT_LEAD_MAX_CHARS))])).not.toBeNull();
  });

  test('steps-line', () => {
    expect(stepsLine([])).toBeNull();
    expect(stepsLine([card()])).toEqual({ text: `1 step: ${AGENT_TRACE_TITLES.page_text.done}`, attention: false });
    expect(stepsLine([card(), card({ callId: 'c2', toolName: 'page_audit' })])?.text).toBe(`2 steps: ${AGENT_TRACE_TITLES.page_text.done}, ${AGENT_TRACE_TITLES.page_audit.done}`);
    for (const status of ['failed', 'denied', 'expired'] as const) expect(stepsLine([card(), card({ callId: 'c2', status })])?.attention, status).toBe(true);
    expect(stepsLine([card({ toolName: 'mcp__docs__search', label: 'Search' })])?.attention).toBe(true);
  });

  test('empty-audit-model', () => {
    const finding = (ruleId: string, severity: 'error' | 'warning' | 'info') => ({ ruleId, title: `Title of ${ruleId}`, severity, category: 'title' });
    const audit = (changes: object) => ({ score: 72, band: 'fair', indexable: true, counts: { error: 1, warning: 3, info: 1 }, page: { url: 'https://a.example/', title: { text: ' Shop ', length: 4 } }, findings: [finding('w1', 'warning'), finding('i1', 'info'), finding('e1', 'error'), finding('w2', 'warning'), finding('w3', 'warning')], ...changes }) as unknown as Parameters<typeof emptyAuditModel>[0];
    const model = emptyAuditModel(audit({}));
    expect(model).toMatchObject({ score: 72, band: 'Needs work', tone: 'fair', title: 'Shop', summary: 'Health score · 4 to fix' });
    // Errors before warnings, never a notice, at most three.
    expect(model.findings.map((item) => item.ruleId)).toEqual(['e1', 'w1', 'w2']);
    expect(model.findings).toHaveLength(AGENT_EMPTY_FINDINGS);
    expect(model.findings[0]).toMatchObject({ severity: 'error', detail: 'Error · Title' });
    const clean = emptyAuditModel(audit({ score: 100, band: 'good', counts: { error: 0, warning: 0, info: 1 }, findings: [finding('i1', 'info')], page: { url: 'https://a.example/', title: null } }));
    expect(clean).toMatchObject({ band: 'Good', title: 'https://a.example/', summary: 'Health score · nothing to fix', findings: [] });
    // A page that can't be indexed says so instead of a good band.
    expect(emptyAuditModel(audit({ indexable: false, band: 'good' })).tone).toBe('poor');
  });

  test('chat-days-and-times', () => {
    const now = new Date(2026, 2, 10, 15, 0).getTime();
    const item = (id: string, updatedAt: number) => ({ id, title: id, selected: false, running: false, archived: false, updatedAt });
    const items = [item('noon', new Date(2026, 2, 10, 12, 0).getTime()), item('midnight', new Date(2026, 2, 10, 0, 0).getTime()), item('late', new Date(2026, 2, 9, 23, 59).getTime()), item('old', new Date(2026, 2, 8, 23, 59).getTime())];
    expect(chatDayGroups(items, now).map((group) => [group.label, group.items.map((one) => one.id)])).toEqual([
      ['Today', ['noon', 'midnight']],
      ['Yesterday', ['late']],
      ['Earlier', ['old']],
    ]);
    // A day with nothing is left out; so is an empty list.
    expect(chatDayGroups([items[3]!], now).map((group) => group.label)).toEqual(['Earlier']);
    expect(chatDayGroups([], now)).toEqual([]);
    const chatTime = chatTimeFormatter(now);
    expect(chatTime(items[0]!.updatedAt)).toMatch(/\d/);
    expect(chatTime(items[3]!.updatedAt)).not.toContain('2026');
    expect(chatTime(new Date(2025, 11, 31).getTime())).toContain('2025');
    for (const absent of [0, Number.NaN, Number.MAX_VALUE]) expect(chatTime(absent)).toBe('');
  });

  test('route-step', () => {
    expect(routeStep(setup())).toMatchObject({ ok: false, state: AGENT_SETTINGS_WORDS.noKey, action: { page: 'keys', label: AGENT_SETTINGS_WORDS.addKey }, keychain: null });
    expect(routeStep(setup({ keys: { anthropic: false, openai: false, gateway: true }, ready: true }))).toMatchObject({ ok: true, state: AGENT_SETTINGS_WORDS.keySaved, action: null });
    // Ready with no key saved: never "Key saved".
    expect(routeStep(setup({ keys: { anthropic: false, openai: false, gateway: false }, ready: true }))).toMatchObject({ ok: true, state: AGENT_SETTINGS_WORDS.ready, action: null });
    // Another route's key is not this one's.
    expect(routeStep(setup({ keys: { anthropic: true, openai: false, gateway: false } }))).toMatchObject({ ok: false });
    expect(routeStep(setup({ protection: 'weak' })).keychain).toBe(protectionMessage({ protection: 'weak' }));
    expect(routeStep(setup({ route: 'chatgpt' }))).toMatchObject({ ok: false, action: { page: 'route', label: AGENT_SETTINGS_WORDS.signIn } });
    // A ChatGPT plan that isn't ready says what it needs: only an account that is out is asked to sign in.
    const base = setup().chatgpt;
    const plan = (account: Partial<typeof base.account>, models: typeof base.models = []) => routeStep(setup({ route: 'chatgpt', chatgpt: { account: { ...base.account, ...account }, models } }));
    const listed = [{ id: 'chatgpt/gpt-x', label: 'GPT X' }] as unknown as typeof base.models;
    expect(plan({ state: 'signed-out' }).action?.label).toBe(AGENT_SETTINGS_WORDS.signIn);
    expect(plan({ state: 'expired' }).action?.label).toBe(CHATGPT_UI.signInAgain);
    expect(plan({ state: 'pending' })).toMatchObject({ ok: false, state: CHATGPT_UI.checklist.pending, action: null });
    expect(plan({ state: 'signed-in', planUsage: 'declined' } as never, listed)).toMatchObject({ ok: false, state: CHATGPT_UI.checklist.planUsageOff, action: { page: 'route', label: CHATGPT_UI.reconsentButton } });
    expect(plan({ state: 'signed-in', planUsage: 'on' })).toMatchObject({ ok: false, state: CHATGPT_UI.noModels, action: null });
    expect(plan({ state: 'signed-in', planUsage: 'on' }, listed)).toMatchObject({ ok: false, action: { page: 'route', label: AGENT_SETTINGS_WORDS.chooseModel } });
    // A local program holds its own account: no keychain line, whatever this computer has.
    expect(routeStep(setup({ route: 'pi', modelId: 'pi/default', protection: 'weak' }))).toMatchObject({ ok: false, state: `pi ${AGENT_CLI_WORDS.missing}`, action: { page: 'route', label: AGENT_SETTINGS_WORDS.setUp }, keychain: null });
    expect(modelStepText(setup())).toBe('Anthropic · Reasoning: Auto');
    expect(modelShortLabel('anthropic/claude-sonnet-5-5')).toBe('Sonnet 5.5');
    expect(modelShortLabel('openai/gpt-5')).toBe(AGENT_MODEL_LABELS['openai/gpt-5']);
  });

  test('grant-sites-and-skill-jobs', () => {
    const grant = (tool: string, origin: string, createdAt: number) => ({ tool, label: tool, origin, createdAt });
    const day = 86_400_000;
    const sites = grantSites(grantItems([grant('click', 'https://a.example', day), grant('navigate', 'https://b.example', day), grant('navigate', 'https://a.example', day), grant('click', 'https://b.example', 90 * day)] as Parameters<typeof grantItems>[0]));
    expect(sites.map((site) => [site.origin, site.items.map((item) => item.tool), site.since !== null])).toEqual([
      ['https://a.example', ['click', 'navigate'], true],
      ['https://b.example', ['navigate', 'click'], false],
    ]);
    // Every built-in is in exactly one job; one no job lists is still shown.
    const listed = AGENT_SKILL_JOBS.flatMap((job) => [...job.skills]) as string[];
    expect([...listed].sort()).toEqual([...BUILTIN_SKILL_IDS].sort());
    const view = (id: string, builtin: boolean, enabled = true): AgentSkillView => ({ id, name: id, description: '', pageNote: '', inputs: [], builtin, category: builtin ? 'page' : 'yours', enabled });
    const groups = skillJobGroups([...BUILTIN_SKILL_IDS.map((id) => view(id, true, id !== 'audit-this-page')), view('brand-new', true), view('mine', false)]);
    expect(groups.map((group) => group.label)).toEqual([...AGENT_SKILL_JOBS.map((job) => job.label), AGENT_SKILL_OTHER_JOB, SKILL_USER_GROUP_LABEL]);
    expect(groups.flatMap((group) => group.items)).toHaveLength(BUILTIN_SKILL_IDS.length + 2);
    expect(groups[0]!.on).toBe(groups[0]!.items.length - 1);
  });

  test('skill-picker-grouped-by-category', () => {
    const view = (id: string, category: AgentSkillView['category']): AgentSkillView => ({ id, name: id, description: '', pageNote: '', inputs: [], builtin: category !== 'yours', category, enabled: true });
    // Listed in main's order, which is not the picker's: the picker regroups.
    const listed = [view('mine-one', 'yours'), view('find-queries', 'search'), view('check-tags', 'technical'), view('audit', 'page'), view('brief', 'content'), view('check-links', 'technical'), view('mine-two', 'yours')];
    const groups = skillOptionGroups(listed);
    expect(groups.map((group) => group.label)).toEqual([null, ...SKILL_CATEGORIES.map((category) => SKILL_CATEGORY_LABELS[category]), SKILL_USER_GROUP_LABEL]);
    expect(groups.map((group) => group.options.map((option) => option.value))).toEqual([[''], ['audit'], ['brief'], ['check-tags', 'check-links'], ['find-queries'], ['mine-one', 'mine-two']]);
    // The user's own skills come last and keep their mark; the first choice is never grouped.
    expect(groups.at(-1)!.options.map((option) => option.label)).toEqual(['mine-one (Your skill)', 'mine-two (Your skill)']);
    expect(groups[0]).toEqual({ label: null, options: [{ value: '', label: 'Write a message' }] });
    // A category with no skill, and "Your skills" with none, are left out.
    expect(skillOptionGroups([view('audit', 'page')]).map((group) => group.label)).toEqual([null, SKILL_CATEGORY_LABELS.page]);
    // Every built-in lands in a labelled group of its category.
    const pack = BUILTIN_SKILL_IDS.map((id) => view(id, BUILTIN_SKILL_CATEGORY[id]));
    const packGroups = skillOptionGroups(pack);
    expect(packGroups.flatMap((group) => group.options.map((option) => option.value)).filter((value) => value !== '')).toHaveLength(BUILTIN_SKILL_IDS.length);
    expect(packGroups.map((group) => group.label)).toEqual([null, ...SKILL_CATEGORIES.map((category) => SKILL_CATEGORY_LABELS[category])]);
  });

  test('skill-picker-lists-enabled-only-and-searches', () => {
    const off = { ...SKILLS[1]!, enabled: false };
    const listed = [SKILLS[0]!, off, SKILLS[2]!];
    // A switched-off skill is not offered; main's order is kept.
    expect(pickerSkills(listed, '', '').map((skill) => skill.id)).toEqual(['audit-this-page', 'plain-skill']);
    expect(skillOptionGroups(pickerSkills(listed, '', '')).flatMap((group) => group.options.map((option) => option.value))).toEqual(['', 'audit-this-page', 'plain-skill']);
    // The search filters what is offered (name, description or id; folded).
    expect(pickerSkills(listed, '  PLAIN ', '').map((skill) => skill.id)).toEqual(['plain-skill']);
    expect(pickerSkills(listed, 'summarise', '').map((skill) => skill.id)).toEqual(['audit-this-page']);
    expect(pickerSkills(listed, 'nothing like it', '')).toEqual([]);
    // The skill picked stays offered while the search moves on, but a switched-off one does not.
    expect(pickerSkills(listed, 'plain', 'audit-this-page').map((skill) => skill.id)).toEqual(['audit-this-page', 'plain-skill']);
    expect(pickerSkills(listed, '', 'rewrite-title-meta').map((skill) => skill.id)).toEqual(['audit-this-page', 'plain-skill']);
    // The picked skill is looked up among the offered ones only.
    expect(pickedSkill(pickerSkills(listed, '', ''), 'rewrite-title-meta')).toBeNull();
  });

  test('skill-view-helpers', () => {
    expect(skillOptionGroups([])).toEqual([{ label: null, options: [{ value: '', label: 'Write a message' }] }]);
    expect(skillOptionGroups(SKILLS).flatMap((group) => group.options.map((option) => option.value))).toEqual(['', 'audit-this-page', 'rewrite-title-meta', 'plain-skill']);
    expect(pickedSkill(SKILLS, '')).toBeNull();
    expect(pickedSkill(SKILLS, 'gone')).toBeNull();
    expect(pickedSkill(SKILLS, 'plain-skill')?.name).toBe('Plain skill');
    const rewrite = SKILLS[1]!;
    const page = { tabId: 3, documentSeq: 2, url: 'https://shop.example.com/tea' };
    expect(skillRequest(rewrite, {}, page)).toEqual({ page, skillId: 'rewrite-title-meta' });
    expect(skillRequest(rewrite, { targetQuery: ' tea ', userNote: '' }, page)).toEqual({ page, skillId: 'rewrite-title-meta', targetQuery: 'tea' });
    expect(skillRequest(rewrite, { userNote: 'n'.repeat(SKILL_SLOT_MAX_CHARS.userNote + 9) }, page).userNote).toHaveLength(SKILL_SLOT_MAX_CHARS.userNote);
    // A field for a slot the skill doesn't declare is never sent.
    expect(skillRequest(SKILLS[0]!, { targetQuery: 'tea', userNote: 'mobile' }, null)).toEqual({ page: null, skillId: 'audit-this-page', userNote: 'mobile' });
    expect(userMessageSkillLabel({ kind: 'user', id: 'e1', text: 'note', skill: { id: 'audit-this-page', name: 'Audit this page' } })).toBe('Skill: Audit this page');
    expect(userMessageSkillLabel({ kind: 'user', id: 'e1', text: 'hi' })).toBeNull();
    expect(userMessageSkillLabel({ kind: 'assistant', id: 'e2', text: 'x', tools: [], streaming: false })).toBeNull();
  });

  test('skill-view-review-helpers', () => {
    // Invisible characters dropped before the IPC; a cut never splits a surrogate pair.
    const rewrite = SKILLS[1]!;
    expect(skillRequest(rewrite, { userNote: 'Fam\u00adily \u{1F468}\u200d\u{1F469} \u202enote' }, null)).toEqual({ page: null, skillId: 'rewrite-title-meta', userNote: 'Family \u{1F468}\u{1F469} note' });
    const long = skillRequest(rewrite, { userNote: `${'n'.repeat(SKILL_SLOT_MAX_CHARS.userNote - 1)}\u{1F600}` }, null).userNote!;
    expect(long).toHaveLength(SKILL_SLOT_MAX_CHARS.userNote - 1);
    // The user's own skills are marked.
    expect(skillDisplayName({ name: 'Mine', builtin: false })).toBe('Mine (Your skill)');
    expect(skillDisplayName({ name: 'Audit this page', builtin: true })).toBe('Audit this page');
    // A palette run goes to the chat on screen only when it works on the active tab.
    expect(skillRunChatId({ id: 'c1', tabId: 3 }, 3)).toBe('c1');
    expect(skillRunChatId({ id: 'c1', tabId: 3 }, 4)).toBeNull();
    expect(skillRunChatId({ id: 'c1', tabId: null }, 4)).toBeNull();
    expect(skillRunChatId(null, 4)).toBeNull();
    expect(skillRunChatId({ id: 'c1', tabId: 3 }, null)).toBeNull();
    // The page a run is about: the chat's own tab wherever it is, else the active one; none when it is closed.
    const tabs = [
      { id: 3, documentSeq: 1, url: 'https://a.example.com/x?q=1#top' },
      { id: 4, documentSeq: 7, url: 'https://b.example.com/' },
    ] as unknown as TabState[];
    const [a, b] = [{ tabId: 3, documentSeq: 1, url: 'https://a.example.com/x?q=1' }, { tabId: 4, documentSeq: 7, url: 'https://b.example.com/' }];
    expect(skillPage({ tabId: 3 }, tabs, 4)).toEqual(a);
    expect(skillPage({ tabId: null }, tabs, 4)).toEqual(b);
    expect(skillPage(null, tabs, 4)).toEqual(b);
    expect(skillPage({ tabId: 9 }, tabs, 4)).toBeNull();
    expect(skillPage(null, tabs, null)).toBeNull();
    // Whether that is another tab than the one on screen, and its title.
    const titled = [{ ...tabs[0]!, title: 'Page A' }, { ...tabs[1]!, title: 'Page B' }];
    expect(skillTab({ tabId: 3 }, titled, 4)).toEqual({ elsewhere: true, title: 'Page A' });
    expect(skillTab({ tabId: 4 }, titled, 4)).toEqual({ elsewhere: false, title: 'Page B' });
    expect(skillTab({ tabId: null }, titled, 4)).toEqual({ elsewhere: false, title: 'Page B' });
    expect(skillTab(null, titled, 4)).toEqual({ elsewhere: false, title: 'Page B' });
    expect(skillTab({ tabId: 9 }, titled, 4)).toEqual({ elsewhere: true, title: '' });
    // The editor warns about a built-in's name and acting tools (it still saves).
    expect(skillDraftWarnings({ name: 'Mine', allowedTools: ['page_text'] }, ['Audit this page'])).toEqual([]);
    expect(skillDraftWarnings({ name: '  audit THIS   page ', allowedTools: ['page_text'] }, ['Audit this page'])).toEqual([SKILL_WARNINGS.builtinName]);
    for (const tool of ['navigate', 'click', 'execute_javascript', 'run_ai_search']) expect(skillDraftWarnings({ name: 'Mine', allowedTools: ['page_text', tool] }, [])).toEqual([SKILL_WARNINGS.actingTools]);
  });

  test('probe-approval-title', () => {
    expect(approvalTitle(approval({ toolName: 'run_visibility_probes', label: 'Fetch this page as search and AI crawlers would', risk: 'act', origin: 'https://www.example.com', pageUrl: 'https://www.example.com/a', input: '{}' }))).toBe('Fetch https://www.example.com/a as search and AI crawlers would?');
  });

  test('chat-history-helpers', () => {
    // A user's title: trimmed, one line, bounded.
    expect(chatTitleFromUser('  Tea notes  ')).toBe('Tea notes');
    expect(chatTitleFromUser('t'.repeat(STORED_CHAT_TITLE_MAX_CHARS))).toHaveLength(STORED_CHAT_TITLE_MAX_CHARS);
    for (const bad of ['', '   ', 'two\nlines', 'cr\rhere', 'tab\there', 'sep\u2028here', 'nul\u0000', 't'.repeat(STORED_CHAT_TITLE_MAX_CHARS + 1), 5, null]) expect(chatTitleFromUser(bad), String(bad).slice(0, 12)).toBeNull();
    // The matcher: words in order, any whitespace between, any case; literal (no pattern characters).
    expect(chatSearchMatcher('   ')).toBeNull();
    expect(chatSearchMatcher(undefined)).toBeNull();
    const tea = chatSearchMatcher('Green  TEA')!;
    expect(tea('Fresh green\n\ttea leaves')).toEqual({ index: 6, length: 10 });
    expect(tea('tea green')).toBeNull();
    expect(chatSearchMatcher('ÉTÉ')!('un été chaud')).toEqual({ index: 3, length: 3 });
    expect(chatSearchMatcher('a.b')!('axb')).toBeNull();
    expect(chatSearchMatcher('a.b')!('see a.b here')).toEqual({ index: 4, length: 3 });
    expect(chatSearchMatcher('(x|y)*')!('x')).toBeNull();
    expect(chatSearchMatcher('[a-z]\\d+$/-')!('this [a-z]\\d+$/- that')).toEqual({ index: 5, length: 11 });
    expect(chatSearchMatcher('x'.repeat(CHAT_SEARCH_MAX_CHARS + 50))!('x'.repeat(CHAT_SEARCH_MAX_CHARS))).not.toBeNull();
    // The snippet: one line, bounded, the match inside it, more after than before.
    const short = chatSearchSnippet('The oolong  is\nfresh.', 4, 6);
    expect(short).toEqual({ snippet: 'The oolong is fresh.', start: 4, length: 6 });
    const long = `${'a '.repeat(300)}NEEDLE${' b'.repeat(300)}`;
    const cut = chatSearchSnippet(long, 600, 6);
    expect(cut.snippet).toHaveLength(CHAT_SEARCH_SNIPPET_CHARS);
    expect(cut.snippet.slice(cut.start, cut.start + cut.length)).toBe('NEEDLE');
    expect(cut.start).toBe(Math.floor((CHAT_SEARCH_SNIPPET_CHARS - 6) / 3));
    // Near the end, the room goes before the match.
    const end = chatSearchSnippet(`${'a'.repeat(300)} NEEDLE`, 301, 6);
    expect(end.snippet).toHaveLength(CHAT_SEARCH_SNIPPET_CHARS);
    expect(end.snippet.endsWith('NEEDLE')).toBe(true);
    // A match longer than the snippet is cut; never half a surrogate pair at either end.
    expect(chatSearchSnippet('z'.repeat(500), 0, 500).snippet).toHaveLength(CHAT_SEARCH_SNIPPET_CHARS);
    // With a surrogate pair at the cut, the match is one shorter, and no text from after it follows.
    const longHit = chatSearchSnippet(`${'z'.repeat(CHAT_SEARCH_SNIPPET_CHARS - 1)}😀zz AFTER`, 0, CHAT_SEARCH_SNIPPET_CHARS + 3);
    expect(longHit).toEqual({ snippet: 'z'.repeat(CHAT_SEARCH_SNIPPET_CHARS - 1), start: 0, length: CHAT_SEARCH_SNIPPET_CHARS - 1 });
    const emoji = '😀'.repeat(200);
    const pairs = chatSearchSnippet(`${emoji}x${emoji}`, 400, 1);
    expect(pairs.snippet.slice(pairs.start, pairs.start + 1)).toBe('x');
    expect(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(pairs.snippet)).toBe(false);
    // A search reads per chat what the panel keeps of it in memory.
    expect(CHAT_SEARCH_SCAN_MAX_CHARS).toBe(CHAT_ENTRIES_MAX_CHARS);
    // The panel's helpers: a view's chats, and a snippet in three parts.
    const chats = [
      { id: 'a', title: 'A', tabId: null, updatedAt: 2, running: false, archived: false },
      { id: 'b', title: 'B', tabId: null, updatedAt: 1, running: false, archived: true },
    ];
    expect(chatsInView(chats, 'active').map((chat) => chat.id)).toEqual(['a']);
    expect(chatsInView(chats, 'archived').map((chat) => chat.id)).toEqual(['b']);
    expect(snippetParts({ snippet: 'The oolong is fresh.', start: 4, length: 6 })).toEqual({ before: 'The ', hit: 'oolong', after: ' is fresh.' });
    expect(snippetParts({ snippet: 'abc', start: 2, length: 9 })).toEqual({ before: 'ab', hit: 'c', after: '' });
  });
});

// Phase 11 Task 9 (specs/agent-attach.feature.md): when `@` opens the attach menu.
describe('attach menu trigger', () => {
  test('at-menu-trigger', () => {
    expect(atMenuTrigger('@', 1)).toBe(true);
    expect(atMenuTrigger('compare @', 9)).toBe(true);
    expect(atMenuTrigger('line\n@', 6)).toBe(true);
    expect(atMenuTrigger('me@x', 3)).toBe(false);
    expect(atMenuTrigger('@x', 2)).toBe(false);
    expect(atMenuTrigger('', 0)).toBe(false);
    expect(withoutAtTrigger('compare @ now', 9)).toEqual({ text: 'compare  now', caret: 8 });
    expect(withoutAtTrigger('me@', 3)).toEqual({ text: 'me@', caret: 3 });
    expect(attachmentName({ title: '  ', origin: 'https://a.example' })).toBe('https://a.example');
    expect(attachmentName({ title: 'A', origin: 'https://a.example' })).toBe('A');
  });
});
