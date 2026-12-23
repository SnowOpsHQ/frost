// Spec: specs/skills.spec.ts (skillPageNote, skillChatNote)
// Acceptance: specs/skills.feature.md (Running: skill-says-what-it-sends)
import { expect, test } from 'vitest';
import { AGENT_TOOL_NAMES } from '@app/specs/agent-tools.spec';
import { PALETTE_DESCRIPTION_MAX_CHARS } from '@app/specs/command-palette.spec';
import { SKILL_TOOL_SENDS, skillChatNote, skillPageNote } from '@app/specs/skills.spec';
import { auditThisPageSkill, BUILTIN_SKILLS } from '../skills';

const both = 'Review {{pageUrl}} (titled {{pageTitle}}).';
const ADDRESS = 'address, with any query string (after “?”)';
const noteOf = (instructions: string, ...allowedTools: string[]) => skillPageNote({ instructions, allowedTools });

test('skill-says-what-it-sends', () => {
  // The template's slots are sent; what a tool answers with may be.
  expect(skillPageNote(auditThisPageSkill)).toBe(`This skill sends your AI provider this page’s ${ADDRESS}, and its title. It may also send its SEO audit, facts and text.`);
  expect(noteOf('Read {{pageUrl}}.')).toBe(`This skill sends your AI provider this page’s ${ADDRESS}.`);
  expect(noteOf('Read {{pageUrl}}.', 'page_data')).toBe(`This skill sends your AI provider this page’s ${ADDRESS}. It may also send its title and facts.`);
  expect(noteOf('Read {{pageTitle}}.', 'page_text')).toBe('This skill sends your AI provider this page’s title. It may also send its text.');
  expect(noteOf('Read {{pageTitle}}.', 'page_data')).toBe(`This skill sends your AI provider this page’s title. It may also send its facts and ${ADDRESS}.`);
  expect(noteOf('Compare {{targetQuery}}.', 'serp_results')).toBe('This skill may send your AI provider this page’s search results.');
  expect(noteOf('Say hello.', 'navigate')).toBe(`This skill may send your AI provider this page’s title and ${ADDRESS}.`);
  expect(noteOf('Say hello.', 'run_visibility_probes', 'visibility_probes')).toBe(`This skill may send your AI provider this page’s title, crawler probes and ${ADDRESS}.`);
  expect(noteOf('Say hello.', 'show_surface', 'search_intent')).toBe('This skill adds nothing about this page.');
  // A script can read anything.
  expect(noteOf(both, 'page_text', 'execute_javascript')).toBe(`This skill sends your AI provider this page’s ${ADDRESS}, and its title. It may also send its whole content.`);
});

test('skill-note-tells-of-the-chat-it-runs-in', () => {
  const sent = [{}];
  expect(skillChatNote(null)).toBe('');
  expect(skillChatNote({ messages: [], attachments: [] })).toBe('');
  expect(skillChatNote({ messages: sent, attachments: [] })).toBe('The chat so far is sent too, with what was read for it.');
  expect(skillChatNote({ messages: sent, attachments: [{}] })).toBe('The chat so far is sent too, with what was read for it and the sites of its attached tabs.');
  expect(skillChatNote({ messages: [], attachments: [{}] })).toBe('The sites of its attached tabs are sent too.');
});

test('built-in-skills-say-what-they-send', () => {
  const analyse = BUILTIN_SKILLS.find((skill) => skill.id === 'analyse-serp')!;
  expect(skillPageNote(analyse)).toBe(`This skill may send your AI provider this page’s title, facts, search results and ${ADDRESS}.`);
  for (const skill of BUILTIN_SKILLS) {
    const note = skillPageNote(skill);
    const sends = skill.allowedTools.map((tool) => SKILL_TOOL_SENDS[tool]);
    expect(note.includes(ADDRESS), `${skill.id}: address and query`).toBe(skill.instructions.includes('{{pageUrl}}') || sends.some((sent) => sent.address));
    expect(note.includes('title'), `${skill.id}: title`).toBe(skill.instructions.includes('{{pageTitle}}') || sends.some((sent) => sent.title));
    for (const { reads } of sends) if (reads !== null) expect(note, skill.id).toContain(reads);
  }
});

test('the longest page note fits the palette', () => {
  const tools = AGENT_TOOL_NAMES.filter((tool) => SKILL_TOOL_SENDS[tool].address || SKILL_TOOL_SENDS[tool].title || SKILL_TOOL_SENDS[tool].reads !== null);
  for (const instructions of ['', '{{pageTitle}}', '{{pageUrl}}', both]) {
    for (let set = 0; set < 2 ** tools.length; set += 1) {
      const note = noteOf(instructions, ...tools.filter((_, index) => (set & (2 ** index)) !== 0));
      if (`Runs in the agent panel. ${note}`.length > PALETTE_DESCRIPTION_MAX_CHARS) expect(note).toBe('short enough');
    }
  }
});
