// Spec: specs/agent-tools.spec.ts (CLI_ROUTES, CLI_EXECUTABLES)
// Acceptance: specs/agent-cli-launcher.feature.md (Fixed commands, Reply, Errors)
import { describe, expect, test } from 'vitest';
import { CLI_EXECUTABLES, CLI_ROUTES, type CliRoute } from '@app/specs/agent-tools.spec';
import { CLI_ARGS, cliStdin, parseCliReply } from '../commands';
import { CLI_FAILURE_CODES, CliFailure, cliFailureMessage } from '../failure';

const failureOf = (run: () => unknown): CliFailure => {
  try {
    run();
  } catch (error) {
    if (error instanceof CliFailure) return error;
    throw error;
  }
  throw new Error('expected a CliFailure');
};

describe('cli-fixed-argv', () => {
  test('each route has a fixed argument list (golden)', () => {
    expect(CLI_ARGS['claude-code']).toEqual([
      '--print',
      '--output-format',
      'json',
      '--input-format',
      'text',
      '--no-session-persistence',
      '--safe-mode',
      '--tools',
      '',
      '--strict-mcp-config',
      '--disable-slash-commands',
      '--permission-prompts',
      'none',
      '--no-chrome',
    ]);
    expect(CLI_ARGS.antigravity).toEqual([
      '--agent',
      'frost-chat',
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--disable-slash-commands',
      '--sandbox',
      '--settings',
      JSON.stringify({
        permissions: {
          deny: ['read_file(*)', 'write_file(*)', 'command(*)', 'read_url(*)', 'execute_url(*)', 'download_url(*)', 'mcp(*)'],
        },
      }),
    ]);
    expect(CLI_ARGS.pi).toEqual([
      '--print',
      '--mode',
      'text',
      '--no-session',
      '--no-tools',
      '--no-extensions',
      '--no-mcp',
      '--no-skills',
      '--no-prompt-templates',
      '--no-themes',
      '--no-context-files',
      '--no-approve',
      '--offline',
    ]);
  });

  test('argv is frozen and has an entry for every route only', () => {
    expect(Object.keys(CLI_ARGS).sort()).toEqual([...CLI_ROUTES].sort());
    for (const route of CLI_ROUTES) {
      expect(Object.isFrozen(CLI_ARGS[route])).toBe(true);
      // Nothing that resumes, continues, skips permissions or names a model, project or file.
      for (const arg of CLI_ARGS[route]) {
        expect(arg).not.toMatch(/^(--continue|-c|--resume|-r|--conversation|--session|--dangerously|--model|--project|--add-dir|--api-key|@)/);
      }
    }
  });
});

describe('cli-prompt-on-stdin', () => {
  test('Claude Code and Pi read the prompt as plain text', () => {
    expect(cliStdin('claude-code', 'hello\nworld')).toBe('hello\nworld');
    expect(cliStdin('pi', '- starts with a dash')).toBe('- starts with a dash');
  });

  test('Antigravity reads one stream-json user line', () => {
    const line = cliStdin('antigravity', 'say "hi"\nplease');
    expect(line.endsWith('\n')).toBe(true);
    expect(line.slice(0, -1)).not.toContain('\n');
    expect(JSON.parse(line)).toEqual({ event: 'user', message: { content: 'say "hi"\nplease' } });
  });
});

test('cli-linear-reply: long internal whitespace does not block the main process', () => {
  const reply = 'first' + ' '.repeat(48_000) + 'last';
  const start = performance.now();
  expect(parseCliReply('pi', reply + '  \n')).toBe(reply);
  expect(performance.now() - start).toBeLessThan(500);
});

describe('cli-parse-final-text', () => {
  test('Claude Code: the JSON result field', () => {
    const stdout = JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'Hello there.\n', session_id: 'x', total_cost_usd: 0 });
    expect(parseCliReply('claude-code', `${stdout}\n`)).toBe('Hello there.');
  });

  test('Antigravity: the first result event with SUCCESS', () => {
    const lines = [
      { event: 'init', conversation_id: 'c', init: { cwd: '/tmp/x', tools: [], permission_mode: 'request-review' } },
      { event: 'step_update', step_update: { step_index: 0, state: 'DONE', step_type: 'user_input' } },
      { event: 'step_update', step_update: { step_index: 2, state: 'DONE', step_type: 'agent_response', text_delta: 'apple\n' } },
      { event: 'result', result: { conversation_id: 'c', status: 'SUCCESS', response: 'apple\n', num_turns: 1 } },
    ];
    const stdout = `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`;
    expect(parseCliReply('antigravity', stdout)).toBe('apple');
  });

  test('Antigravity: unreadable lines before the result are skipped', () => {
    const stdout = `not json\n${JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: 'ok' } })}\r\n`;
    expect(parseCliReply('antigravity', stdout)).toBe('ok');
  });

  test('Pi: stdout, trailing whitespace removed, leading kept', () => {
    expect(parseCliReply('pi', '  indented answer\n\n')).toBe('  indented answer');
  });
});

describe('cli-parse-failures', () => {
  const cases: [CliRoute, string, string][] = [
    ['claude-code', JSON.stringify({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'secret detail' }), 'failed'],
    ['claude-code', JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Credit balance is too low' }), 'failed'],
    ['claude-code', JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '   ' }), 'failed'],
    ['claude-code', JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 42 }), 'bad-output'],
    ['claude-code', JSON.stringify({ type: 'assistant' }), 'bad-output'],
    ['claude-code', 'plain text', 'bad-output'],
    ['claude-code', '', 'bad-output'],
    ['antigravity', JSON.stringify({ event: 'result', result: { status: 'ERROR', response: '', error: 'authentication required' } }), 'failed'],
    ['antigravity', JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: '' } }), 'failed'],
    ['antigravity', JSON.stringify({ event: 'result', result: { status: 'SUCCESS' } }), 'bad-output'],
    ['antigravity', JSON.stringify({ event: 'init' }), 'bad-output'],
    ['antigravity', '', 'bad-output'],
    ['pi', '', 'failed'],
    ['pi', '\n \n', 'failed'],
  ];
  test.each(cases)('%s %s → %s', (route, stdout, code) => {
    const failure = failureOf(() => parseCliReply(route, stdout));
    expect(failure.code).toBe(code);
    expect(failure.message).not.toContain('secret detail');
    expect(failure.message).not.toContain('authentication required');
    expect(failure.message).not.toContain('Credit balance');
  });
});

describe('cli-fixed-errors', () => {
  test('every code has a fixed message naming the program and nothing else', () => {
    for (const route of CLI_ROUTES) {
      for (const code of CLI_FAILURE_CODES) {
        const failure = new CliFailure(code, route);
        expect(failure.code).toBe(code);
        expect(failure.route).toBe(route);
        expect(failure.name).toBe('CliFailure');
        expect(failure.message).toBe(cliFailureMessage(code, route));
        expect(failure.message).toContain(`\`${CLI_EXECUTABLES[route]}\``);
        expect(failure.message).toMatch(/^[\x20-\x7e]+$/);
      }
    }
  });

  test('messages are actionable', () => {
    expect(cliFailureMessage('not-found', 'claude-code')).toMatch(/install/i);
    expect(cliFailureMessage('failed', 'pi')).toMatch(/sign/i);
  });
});
