import type { CliRoute } from '@app/specs/agent-tools.spec';
import { CliFailure } from './failure';

// Each route's fixed command line, what goes on its stdin, and how its stdout becomes the final
// assistant text (acceptance `specs/agent-cli-launcher.feature.md`, Fixed commands and Reply;
// behavioral detail in `docs/plans/agent-cli-launcher.md`). Nothing here takes a value from the
// renderer, page or runtime except the prompt, which goes to stdin only.

/** Request a text-only agent in addition to permission rules. The installed CLI can still
 * advertise native tools, so main also asks for consent on each user-started turn. */
export const ANTIGRAVITY_AGENT_NAME = 'frost-chat';
export const ANTIGRAVITY_AGENT = `---
name: ${ANTIGRAVITY_AGENT_NAME}
description: Answer one frost Agent Chat request using text only.
mainAgent: true
subagent: false
excludeDefaultComponents: true
tools: []
commandExecutionPolicy: off
---
Answer the supplied request in text only. Follow the frost reply format. Never use native tools.
`;

/** Restrict file, command, URL and MCP actions for this session. */
const ANTIGRAVITY_DENY_ALL = JSON.stringify({
  permissions: {
    deny: ['read_file(*)', 'write_file(*)', 'command(*)', 'read_url(*)', 'execute_url(*)', 'download_url(*)', 'mcp(*)'],
  },
});

const frozen = (args: string[]): readonly string[] => Object.freeze(args);

export const CLI_ARGS: Readonly<Record<CliRoute, readonly string[]>> = Object.freeze({
  // Claude Code 2.1: print mode reads the prompt from stdin; JSON output tells a success from an
  // error result. Safe mode turns off CLAUDE.md, skills, plugins, hooks and MCP servers but keeps
  // the user's own login; `--tools ''` removes every built-in tool.
  'claude-code': frozen([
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
  ]),
  // Antigravity CLI 1.5: only `--input-format stream-json` reads a prompt from stdin, and it
  // requires `--output-format stream-json`. Closing stdin ends the session after the turn.
  antigravity: frozen([
    '--agent',
    ANTIGRAVITY_AGENT_NAME,
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--disable-slash-commands',
    '--sandbox',
    '--settings',
    ANTIGRAVITY_DENY_ALL,
  ]),
  // Pi: piped stdin is the prompt in print mode; text mode prints only the final assistant text.
  pi: frozen([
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
  ]),
});

/** What the route's process reads on stdin for `prompt`. */
export function cliStdin(route: CliRoute, prompt: string): string {
  if (route === 'antigravity') return `${JSON.stringify({ event: 'user', message: { content: prompt } })}\n`;
  return prompt;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
};

/** The first event precedes the prompt. The list is a catalogue, not proof of isolation. */
export function antigravityStartup(line: string): 'ready' | 'failed' | 'bad-output' {
  const event = parseJson(line);
  if (!isRecord(event)) return 'bad-output';
  // A sign-in failure can arrive before init. Never expose the program's diagnostic.
  if (event['event'] === 'result' && isRecord(event['result']) && event['result']['status'] === 'ERROR') return 'failed';
  const init = event['init'];
  if (event['event'] !== 'init' || !isRecord(init) || init['agent'] !== ANTIGRAVITY_AGENT_NAME || init['permission_mode'] !== 'request-review' || !Array.isArray(init['tools'])) return 'bad-output';
  return 'ready';
}

/** The reply text, trailing whitespace removed; an empty one is a failed call. */
function replyText(route: CliRoute, text: string): string {
  const trimmed = text.trimEnd();
  if (trimmed === '') throw new CliFailure('failed', route);
  return trimmed;
}

/**
 * The final assistant text from a successful exit's stdout. Throws a `CliFailure` (`failed` for an
 * error result or an empty reply, `bad-output` for output of the wrong shape); its message never
 * carries the CLI's own text.
 */
export function parseCliReply(route: CliRoute, stdout: string): string {
  switch (route) {
    case 'claude-code': {
      const value = parseJson(stdout.trim());
      if (!isRecord(value) || value['type'] !== 'result') throw new CliFailure('bad-output', route);
      if (value['is_error'] !== false || value['subtype'] !== 'success') throw new CliFailure('failed', route);
      if (typeof value['result'] !== 'string') throw new CliFailure('bad-output', route);
      return replyText(route, value['result']);
    }
    case 'antigravity': {
      for (const line of stdout.split('\n')) {
        const value = parseJson(line.trim());
        if (!isRecord(value) || value['event'] !== 'result') continue;
        const result = value['result'];
        if (!isRecord(result)) throw new CliFailure('bad-output', route);
        if (result['status'] !== 'SUCCESS') throw new CliFailure('failed', route);
        if (typeof result['response'] !== 'string') throw new CliFailure('bad-output', route);
        return replyText(route, result['response']);
      }
      throw new CliFailure('bad-output', route);
    }
    case 'pi':
      return replyText(route, stdout);
  }
}
