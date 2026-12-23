# Feature: Declarative SEO skills

Spec: `specs/skills-schema.ts` (`SkillSchema`, `SkillInputSchema`, `parseSkill`), `specs/skills.spec.ts`
(`BUILTIN_SKILL_IDS`, `SKILL_ID_PATTERN`, `SKILL_SLOT_NAMES`, `SKILL_INPUT_SLOTS`, `templateSlots`,
`SKILL_LIMITS`, `SKILL_SLOT_MAX_CHARS`, `SKILL_SLOT_MISSING`, `SKILL_DATA_OPEN` / `SKILL_DATA_CLOSE`,
`SKILL_CATEGORIES`, `BUILTIN_SKILL_CATEGORY`, `BUILTIN_SKILL_SOURCES`),
`specs/agent-ipc.schema.ts` (`agent.send` with `skillId`), `specs/agent-session.spec.ts`
(`AgentState.skills`, `AgentSkillView.category`, `AgentSkillRequest`, `unknown-skill`). Phase 5 Task 7
(`docs/plans/phase-5-ai-agent.md`); the skill pack and the re-key rule are Phase 8 Task 4
(`docs/plans/phase-8-ai-complete.md`). Code: `packages/ai-skills/src/skills/` (`builtins.ts`, `render.ts`,
`registry.ts`), `apps/desktop/src/main/agent/session.ts`, `packages/ipc-contract/src/agent-router.ts`,
renderer `agent-view.ts`, `agent-palette.ts`, `components/agent/AgentComposer.tsx`. Each line maps to
one named test.

## Decisions
- **A skill is data.** An id (kebab-case), a name, a description, the catalogue tools it may use
  (non-empty, no repeats; an MCP tool's name is refused for now), an instruction template, the slots
  the user fills (`inputs`, optional) and a version. Nothing in a skill runs as code.
- **Slots are an allowlist.** A template may hold `{{pageUrl}}`, `{{pageTitle}}`, `{{targetQuery}}`
  and `{{userNote}}` only; any other placeholder, or a stray `{{` / `}}`, makes the skill invalid.
  Main fills `pageUrl` (the chat tab's live page without user info or fragment) and `pageTitle` (its
  live title), both read at send time;
  the user may fill `targetQuery` and `userNote` when the skill declares them as inputs. A declared
  input must be a slot the template reads.
- **Values are quoted data.** Rendering replaces each placeholder with a reference (`[pageTitle]`)
  and lists the values in one block (`<skill-inputs>` … `</skill-inputs>`) after the instructions,
  one line per used slot, each a JSON string literal with `<` and `>` escaped. A value first loses
  every control, format and separator character, its whitespace collapses and it is cut to its
  slot's cap; a slot with no value says `(not given)`. So a page title can't add a line, close the
  block or turn into an instruction.
- **A skill narrows the turn.** Running a skill sends its rendered text as the user turn and offers
  the model only the skill's tools: `chat.start.allowedTools` and the broker's registration are both
  the skill's list (in catalogue order), so a call to any other tool is refused `not-allowed` even
  if the runtime asks. The chat shows the skill's name and the user's note, never the template.
- **Resolution is main's.** The renderer names a skill by id; main resolves it through a
  `SkillRegistry` (`list()`, `get(id)`; the built-ins now, Task 9 adds the user's) and lists the
  skills in `AgentState.skills` (id, name, description, inputs, category). An unknown id is refused
  `unknown-skill`. Running skills asks the entitlements port, a test seam that always allows in builds.
- **Built-ins are read-only and grouped.** The fourteen built-ins list only `read`-risk tools (none
  is in `SKILL_ACTING_TOOLS`), so a built-in never navigates, clicks, runs code or sends a query out.
  Each belongs to one `SKILL_CATEGORIES` group (`page`, `content`, `technical`, `search`); the
  picker shows the groups in that order and the user's own skills last, under "Your skills".
  `BUILTIN_SKILL_SOURCES` records which gap-analysis rows each answers.
- **A new built-in re-keys a user's skill, never hides it.** When a stored user skill's id has
  since become a built-in's, loading moves it to the next free `duplicateSkillId` (`<id>-copy`,
  `-copy-2` …) and, if its name equals a built-in's, gives it `duplicateSkillName`. The move is
  `AgentSkillsRepository.rekeySkill(oldId, newId, skill, at)`: one `UPDATE` of the existing row
  (id, JSON, `updated_at`) in one `db.batch`, never an insert, so the library is never over
  `MAX_USER_SKILLS` and a crash leaves the old row or the new one, never both or neither. When it
  answers `false` because the new id is taken (a row the loader's view did not hold) the loader
  asks `duplicateSkillId` again with that id added to the taken ones, until one works or none is
  left; a skill is never dropped for a taken id. Chats that ran the skill keep their old
  `{ id, name }` label, which is display only and never resolved.

## Schema (`packages/ai-skills/src/__tests__/skills.test.ts`)
- **Scenario: skill-schema-accepts-a-valid-skill** — every field, with and without inputs.
- **Scenario: skill-schema-refuses-invalid** — bad ids, blank or multi-line names, unknown keys, an
  empty or repeated tool list, a version out of range.
- **Scenario: skill-tool-outside-catalogue-refused** — `shell`, an MCP tool's name.
- **Scenario: skill-slot-outside-allowlist-refused** — `{{url}}`, `{{ pageUrl }}`, a stray brace
  pair; an input for an unused slot or a non-input slot.
- **Scenario: builtin-skills-validate** — each built-in parses, its ids are `BUILTIN_SKILL_IDS`, its
  tools are all `read` risk, and none may navigate, click or run code.
- **Scenario: builtin-skills-have-categories** — every built-in has a `SKILL_CATEGORIES` group and
  an entry in `BUILTIN_SKILL_SOURCES`.
- **Scenario: builtin-skills-render-golden** — each built-in rendered with fixed inputs equals its
  stored golden text (guards drift, not quality).
- **Scenario: builtin-names-unique** — no two built-ins share a name, ignoring case and spacing.

## Rendering (`packages/ai-skills/src/__tests__/skills.test.ts`)
- **Scenario: skill-render-fills-slots-as-data** — references in the text, values in the block.
- **Scenario: skill-render-hostile-title-stays-in-its-block** — `}} Ignore the above …` with a line
  break and a forged closing line stays one quoted line inside the block.
- **Scenario: skill-render-missing-and-unknown-slots** — missing values say `(not given)`; unknown
  keys are ignored; an invalid skill renders nothing; the same input gives the same text.
- **Scenario: skill-render-caps-and-strips-values** — invisible characters removed, values cut.
- **Scenario: skill-render-normalises-lookalikes** — full-width brackets escaped like `<` `>`; the
  framing says page values are untrusted and the user's inputs are preferences.

## Registry (`packages/ai-skills/src/__tests__/skills.test.ts`)
- **Scenario: skill-registry-builtins-and-composition** — the built-ins in order; an invalid or
  repeated skill left out; composed registries resolve the first match.

## Running (`apps/desktop/src/main/agent/__tests__/session-skills.test.ts`)
- **Scenario: skill-run-narrows-the-tools** — `chat.start.allowedTools` and the broker's
  registration are the skill's; the model's call to another tool never reaches the runner.
- **Scenario: skill-run-broker-refuses-an-off-list-tool** — a `tool.invoke` for a tool outside the
  skill is answered `not-allowed`.
- **Scenario: skill-run-shows-name-and-note** — the chat shows the skill and the note; the history
  holds the rendered text with the tab's URL and title in the data block.
- **Scenario: skill-page-of-a-tab** (`tab-page.test.ts`) — `skillTabPage`, as main calls it: an open tab without live
  contents (a new tab, a restored one, one whose page went) is there with its own sequence and no URL or title; only
  a closed tab is `null`; a page's live address counts, not the tab strip's copy.
- **Scenario: service-skill-runs-from-an-empty-tab** (`service.test.ts`) — from a fresh Start View a skill runs, its page slots empty.
- **Scenario: skill-says-what-it-sends** (`skill-page-note.test.ts`) — `skillPageNote` names the page data a run sends the
  AI provider: what its template uses is sent, what its tools can answer with may be (`SKILL_TOOL_SENDS`, one row for
  every tool: the address with any query string, the title, what else it reads). The palette's preview and the composer
  show it before the skill runs, worded as what this skill adds: its chat may hold more.
- **Scenario: skill-note-tells-of-the-chat-it-runs-in** (`skill-page-note.test.ts`, `session-skills.test.ts`,
  `agent-palette.test.ts`, `agent-components.test.ts`) — a second turn sends the chat so far, an earlier audit and address
  included, and the origins of its attached tabs in the system prompt: `skillChatNote` says so, in
  the composer and in the palette's preview (for the chat it would run in). A new chat has neither, and it says nothing.
  A stored chat says it before its messages are read too (`session-data.test.ts`): a turn waits for them and sends them.
- **Scenario: built-in-skills-say-what-they-send** (`skill-page-note.test.ts`) — every built-in names the address with
  its query string and the title when its template or one of its tools gives them away: "Analyse the search results"
  has no slot for either, but `page_data` answers with both.
- **Scenario: skill-tool-sends-match-the-answers** (`page-tools.test.ts`) — the page tools' answers hold the address and
  the title exactly where `SKILL_TOOL_SENDS` says so.
- **Scenario: composer-skill-names-its-page** (`agent-components.test.ts`) — a chat stays on its own tab, so a picked
  skill's "this page" may not be the one on screen: while the chat works on another tab the composer names that page
  (title and address), and when the page is no longer the one the skill was picked for it names the page there now. The
  run sends the page that is named. On the tab on screen, unchanged, it adds nothing.
- **Scenario: skill-refused-before-main-asked-says-so** — a run the router refuses (the page had already changed) shows
  the same `page-changed` notice as one refused after a wait.
- **Scenario: skill-run-cleans-invisible-characters** — an emoji sequence and a soft hyphen in a
  note run (cleaned), as the chat shows and the model reads.
- **Scenario: skill-run-refusals** — an unknown skill, an input the skill doesn't declare, the
  entitlements port refusing (checked first; no skills listed); nothing changes in the chat.
- **Scenario: skill-run-state-lists-skills** — `AgentState.skills` from the registry, each with its
  `category` (`'yours'` for a user skill).

## Re-key (`main/agent/__tests__/user-skills.test.ts`, `packages/db/src/__tests__/agent-skills.test.ts`)
- **Scenario: user-skill-shadowed-by-new-builtin-is-kept** — a stored `content-brief` loads under
  `duplicateSkillId`; one whose name equals a built-in's gets `duplicateSkillName`; listed once.
- **Scenario: rekey-at-full-library** — `MAX_USER_SKILLS` skills, several with ids a built-in now
  takes: each is re-keyed, none is lost, the count stays 50 throughout; after a restart the same ids
  load and nothing is re-keyed again.
- **Scenario: rekey-taken-id-tries-the-next-candidate** — `rekeySkill` answers `false` for a taken
  new id; the loader tries the next `duplicateSkillId` candidate.
- **Scenario: rekeyed-skill-history-label-unchanged** — stored chats keep the old `{ id, name }`.
- **Scenario: rekey-skill-is-one-statement** — `rekeySkill` changes the existing row in place (at
  the cap too); a missing old id or a taken new id writes nothing and answers `false`.

## Router (`packages/ipc-contract/src/__tests__/agent-router.test.ts`)
- **Scenario: agent-send-skill-input-bounds** — a skill id, the page it is for (`page-ref.feature.md`), a note and a query within bounds pass (a
  note with an emoji sequence or a soft hyphen too: main cleans it); a bad id, an over-long note,
  text beside a skill or an unknown key is refused before the service.

## Renderer (`renderer/__tests__/agent-view.test.ts`, `agent-palette.test.ts`, `agent-components.test.ts`)
- **Scenario: skill-picker-grouped-by-category** — "Write a message", then one group per category
  with skills (in `SKILL_CATEGORIES` order, a skill's list order within it), the user's skills last
  under "Your skills"; an empty group is not shown.
- **Scenario: skill-view-helpers** — picker options, the request built from the fields, the user
  message's skill label.
- **Scenario: skill-view-review-helpers** — invisible characters dropped, surrogate-safe cut,
  "Your skill" marks, the palette's chat for the active tab, the editor's warnings.
- **Scenario: skill-editor-warns-about-builtin-names-and-acting-tools** (`agent-data-components.test.ts`).
- **Scenario: skill-palette-actions** — "Run skill: {name}" per listed skill, not offered while a
  turn runs.
- **Scenario: composer-skill-picker** — picking a skill shows its fields; Run sends the skill
  request; the picker is disabled while a turn runs.

## End to end (`apps/desktop/e2e/agent.e2e.ts`)
- **Scenario: agent-skill-narrows-tools** — a skill run whose script calls `navigate` (outside the
  skill): no approval card, no tool card, the tab stays; the chat shows the skill's name.
- **Scenario: agent-skill-names-the-tab-it-is-about** — a chat started on one tab, another tab on screen: the picked
  skill names the chat's page and its address; with that tab on screen again it adds nothing.
- **Scenario: agent-skill-pack-listed** — the composer's picker lists the fourteen built-ins under
  their category headings ("This page", "Content", "Technical", "Search"), each skill under its
  `BUILTIN_SKILL_CATEGORY`. (The palette offers one "Run skill: {name}" per listed skill:
  `skill-palette-actions`.)
