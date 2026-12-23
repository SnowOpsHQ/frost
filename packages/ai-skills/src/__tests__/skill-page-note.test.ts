// Spec: specs/skills.spec.ts (skillPageNote)
// Acceptance: specs/skills.feature.md (Running: skill-says-what-it-sends)
import { expect, test } from 'vitest';
import { AGENT_TOOL_NAMES } from '@app/specs/agent-tools.spec';
import { PALETTE_DESCRIPTION_MAX_CHARS } from '@app/specs/command-palette.spec';
import { skillPageNote } from '@app/specs/skills.spec';
import { auditThisPageSkill, BUILTIN_SKILLS } from '../skills';

const both = 'Review {{pageUrl}} (titled {{pageTitle}}).';

test('skill-says-what-it-sends', () => {
  expect(skillPageNote(auditThisPageSkill)).toBe('Sends your AI provider this page’s address, with any query string (after “?”), and its title. It may also send its SEO audit, facts and text.');
  expect(skillPageNote({ instructions: 'Read {{pageUrl}}.', allowedTools: ['navigate'] })).toBe('Sends your AI provider this page’s address, with any query string (after “?”).');
  expect(skillPageNote({ instructions: 'Read {{pageTitle}}.', allowedTools: ['page_text'] })).toBe('Sends your AI provider this page’s title. It may also send its text.');
  expect(skillPageNote({ instructions: 'Compare {{targetQuery}}.', allowedTools: ['serp_results', 'page_data'] })).toBe('May send your AI provider this page’s facts.');
  expect(skillPageNote({ instructions: 'Say hello.', allowedTools: ['show_surface'] })).toBe('Sends your AI provider nothing about this page.');
  // Each built-in that names the page says so; the longest note fits the palette's preview.
  for (const skill of BUILTIN_SKILLS) expect(skillPageNote(skill).includes('address, with any query string'), skill.id).toBe(skill.instructions.includes('{{pageUrl}}'));
  expect(`Runs in the agent panel. ${skillPageNote({ instructions: both, allowedTools: [...AGENT_TOOL_NAMES] })}`.length).toBeLessThanOrEqual(PALETTE_DESCRIPTION_MAX_CHARS);
});
