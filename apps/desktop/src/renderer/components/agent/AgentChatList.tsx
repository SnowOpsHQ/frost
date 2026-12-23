import { useEffect, useMemo, useRef, useState } from 'react';
import { AGENT_CHAT_LIST_WORDS, AGENT_POLISH_TEST_IDS } from '@app/specs/agent-panel.spec';
import {
  CHAT_HISTORY_WORDS,
  CHAT_LIST_FILTERS,
  CHAT_SEARCH_DEBOUNCE_MS,
  CHAT_SEARCH_MAX_CHARS,
  chatSearchMatcher,
  chatTitleFromUser,
  STORED_CHAT_TITLE_MAX_CHARS,
  type ChatExportFormat,
  type ChatListFilter,
  type ChatRetention,
  type ChatSearchMatch,
} from '@app/specs/agent-data.spec';
import type { AgentChatSummary } from '@app/specs/agent-session.spec';
import { agentActions } from '../../agent-actions';
import { focusIsNowhere } from '../../hooks/useHeldFocus';
import { chatDayGroups, chatListItems, chatsInView, chatTime, exportMessage, retentionHint, snippetParts, type ChatListItem } from '../../agent-view';
import { Chip, ChipGroup } from '../Chips';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { MoreIcon } from './agent-icons';

// The chat list (`agent-panel.feature.md`, Chats): every chat, most recently updated first; select
// one to show it, or delete it (a running chat is stopped first, by main). Task 9
// (`agent-data.feature.md`, Export): export one as Markdown or JSON (main asks where, in its own save
// dialog), and a line saying how long chats are kept. Phase 11 Task 8 (`agent-data.feature.md`, Chat
// history): an Active / Archived switch, a search box (main searches titles and the user's and the
// assistant's text, never tool output, and answers a snippet), rename inline (Enter saves, Escape
// cancels) and archive / unarchive. Titles and snippets are untrusted text: React text in
// `<bdi dir="auto">` only, the match in a `<mark>`. docs/plans/surface-polish.md, PR 11: the rows stand under Today,
// Yesterday and Earlier, each with its time and one menu (Rename, Archive, Export, Delete); the open chat is a raised
// card with the same actions in words; how long chats are kept is the list's footer, with the way to change it.

function ExportButtons({ chatId, title }: { readonly chatId: string; readonly title: string }) {
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Opened from a row's menu, which closes: focus goes to the first format.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.querySelector('button')?.focus(), []);
  const run = (format: ChatExportFormat) => {
    setBusy(true);
    setMessage(null);
    void agentActions.exportChat(chatId, format).then((result) => {
      setBusy(false);
      setMessage(exportMessage(result));
    });
  };
  return (
    <div ref={box} className="agent-chat-export" data-testid="agent-chat-export">
      <button type="button" className="agent-button" data-testid="agent-export-markdown" disabled={busy} aria-label={`Export as Markdown: ${title}`} onClick={() => run('markdown')}>
        Markdown
      </button>
      <button type="button" className="agent-button" data-testid="agent-export-json" disabled={busy} aria-label={`Export as JSON: ${title}`} onClick={() => run('json')}>
        JSON
      </button>
      {message !== null ? (
        <span className="agent-key-message" role="status" data-testid="agent-export-message">
          {message}
        </span>
      ) : null}
    </div>
  );
}

/** The title field shown in place of a chat's title while it is renamed. */
function RenameField({ chatId, title, onDone }: { readonly chatId: string; readonly title: string; readonly onDone: () => void }) {
  const [value, setValue] = useState(title);
  const [refused, setRefused] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  /** Counts what was typed, and the field going away: main's answer is about the title as it was sent. */
  const edits = useRef(0);
  // Gone, the field gives focus back to the button that opens it, unless the user moved on.
  useEffect(() => {
    const row = box.current?.closest('li');
    return () => {
      edits.current += 1;
      if (focusIsNowhere('.agent-chat-rename')) row?.querySelector<HTMLElement>(`[data-testid="${AGENT_POLISH_TEST_IDS.chatMore}"], [data-testid="agent-chat-rename"]`)?.focus();
    };
  }, []);
  const save = () => {
    if (chatTitleFromUser(value) === null) {
      setRefused(true);
      return;
    }
    const sent = edits.current;
    void agentActions.renameChat(chatId, value).then((ok) => {
      if (sent !== edits.current) return;
      if (ok) onDone();
      else setRefused(true);
    });
  };
  return (
    <div ref={box} className="agent-chat-rename">
      <input
        type="text"
        className="agent-text-field"
        data-testid="agent-chat-rename-input"
        aria-label={CHAT_HISTORY_WORDS.renameField}
        maxLength={STORED_CHAT_TITLE_MAX_CHARS}
        value={value}
        autoFocus
        onChange={(event) => {
          edits.current += 1;
          setValue(event.target.value);
          setRefused(false);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            save();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onDone();
          }
        }}
      />
      {refused ? (
        <span className="agent-key-message" role="status" data-testid="agent-chat-rename-message">
          {CHAT_HISTORY_WORDS.renameFailed}
        </span>
      ) : null}
    </div>
  );
}

/** A search hit's snippet: the match marked, all of it text. */
function Snippet({ match }: { readonly match: ChatSearchMatch }) {
  const { before, hit, after } = snippetParts(match);
  return (
    <span className="agent-chat-snippet agent-muted" data-testid="agent-chat-snippet">
      <bdi dir="auto">
        {before}
        <mark>{hit}</mark>
        {after}
      </bdi>
    </span>
  );
}

/** What a row can do: the same actions in the open chat's words and in every other row's menu. */
interface RowActions {
  readonly rename: () => void;
  readonly archive: () => void;
  readonly exportChat: () => void;
  readonly remove: () => void;
}

function OpenChatActions({ item, exporting, actions }: { readonly item: ChatListItem; readonly exporting: boolean; readonly actions: RowActions }) {
  return (
    <div className="agent-chat-words">
      <button type="button" className="agent-word" data-testid="agent-chat-rename" aria-label={`${CHAT_HISTORY_WORDS.rename}: ${item.title}`} onClick={actions.rename}>
        {AGENT_CHAT_LIST_WORDS.rename}
      </button>
      <button type="button" className="agent-word" data-testid="agent-chat-archive" aria-label={`${item.archived ? CHAT_HISTORY_WORDS.unarchive : CHAT_HISTORY_WORDS.archive}: ${item.title}`} onClick={actions.archive}>
        {item.archived ? AGENT_CHAT_LIST_WORDS.unarchive : AGENT_CHAT_LIST_WORDS.archive}
      </button>
      <button type="button" className="agent-word" data-testid="agent-chat-export-toggle" aria-label={`Export chat: ${item.title}`} aria-expanded={exporting} onClick={actions.exportChat}>
        {AGENT_CHAT_LIST_WORDS.export}
      </button>
      <button type="button" className="agent-word agent-word-danger" data-testid="agent-chat-delete" aria-label={`Delete chat: ${item.title}`} onClick={actions.remove}>
        {AGENT_CHAT_LIST_WORDS.delete}
      </button>
    </div>
  );
}

function ChatMenu({ item, exporting, actions }: { readonly item: ChatListItem; readonly exporting: boolean; readonly actions: RowActions }) {
  const label = `${AGENT_CHAT_LIST_WORDS.more}: ${item.title}`;
  // Rename and Export put a field or a button in the row and focus it: the menu then leaves focus there. (Export picked
  // again takes its buttons away: focus goes back to the menu's button.)
  const keepsFocus = useRef(false);
  const moving = (act: () => void) => () => {
    keepsFocus.current = true;
    act();
  };
  return (
    <DropdownMenu onOpenChange={(open) => open && (keepsFocus.current = false)}>
      <DropdownMenuTrigger icon className="tw:shrink-0" data-testid={AGENT_POLISH_TEST_IDS.chatMore} aria-label={label} title={AGENT_CHAT_LIST_WORDS.more}>
        <MoreIcon className="agent-more-icon" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="tw:w-44" side="bottom" align="end" aria-label={label} finalFocus={() => !keepsFocus.current}>
        <DropdownMenuItem data-testid="agent-chat-rename" onClick={moving(actions.rename)}>
          {AGENT_CHAT_LIST_WORDS.rename}
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="agent-chat-archive" onClick={actions.archive}>
          {item.archived ? AGENT_CHAT_LIST_WORDS.unarchive : AGENT_CHAT_LIST_WORDS.archive}
        </DropdownMenuItem>
        <DropdownMenuItem data-testid="agent-chat-export-toggle" onClick={exporting ? actions.exportChat : moving(actions.exportChat)}>
          {AGENT_CHAT_LIST_WORDS.export}
        </DropdownMenuItem>
        <DropdownMenuItem destructive data-testid="agent-chat-delete" onClick={actions.remove}>
          {AGENT_CHAT_LIST_WORDS.delete}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AgentChatList({
  chats,
  activeId,
  onSelected,
  onOpenRetention,
  chatRetention,
}: {
  readonly chats: readonly AgentChatSummary[];
  readonly activeId: string | null;
  readonly onSelected: () => void;
  /** The retention footer's Change: Agent settings' Chat history page. */
  readonly onOpenRetention: () => void;
  readonly chatRetention: ChatRetention;
}) {
  const [filter, setFilter] = useState<ChatListFilter>('active');
  const [query, setQuery] = useState('');
  /** Main's answer for the query now (`null`: no query, or not answered yet). */
  const [results, setResults] = useState<readonly AgentChatSummary[] | null>(null);
  const [exporting, setExporting] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The days and their chats as they were last drawn. */
  const drawn = useRef<ReturnType<typeof chatDayGroups>>([]);
  // Another search or filter takes rows away (archiving, its own): what one had open doesn't open again, and take focus,
  // when it is back.
  const closeEditors = (id?: string) => {
    const others = (open: string | null) => (id === undefined || open === id ? null : open);
    setExporting(others);
    setRenaming(others);
  };
  const searching = chatSearchMatcher(query) !== null;
  // Search again when the chats change (one added, renamed, archived, deleted), not on every streamed word.
  const listKey = useMemo(() => chats.map((chat) => `${chat.id}\u0000${chat.updatedAt}\u0000${chat.archived}\u0000${chat.title}`).join('\u0001'), [chats]);
  useEffect(() => {
    if (!searching) {
      setResults(null);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      void agentActions.listChats(filter, query.slice(0, CHAT_SEARCH_MAX_CHARS)).then((answer) => {
        if (live && answer !== null) setResults(answer);
      });
    }, CHAT_SEARCH_DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [filter, query, searching, listKey]);

  const retention = (
    <p className="agent-chats-foot">
      <span data-testid="agent-chats-hint">{retentionHint(chatRetention)}</span>{' '}
      <button type="button" className="agent-link" data-testid={AGENT_POLISH_TEST_IDS.changeRetention} aria-label={`${AGENT_CHAT_LIST_WORDS.changeRetention} how long chats are kept`} onClick={onOpenRetention}>
        {AGENT_CHAT_LIST_WORDS.changeRetention}
      </button>
    </p>
  );
  if (chats.length === 0) {
    return (
      <>
        <div className="agent-scroll">
          <div className="agent-hint" data-testid="agent-chats-empty">
            <p className="agent-hint-title">No chats yet</p>
          </div>
        </div>
        {retention}
      </>
    );
  }
  const found = searching ? (results ?? []) : null;
  // What a row says is always the newest: main's chats, and the search's last answer for its snippet.
  const newest = new Map(chatListItems(chats.map((chat) => ({ ...chat, match: found?.find((hit) => hit.id === chat.id)?.match })), activeId).map((item) => [item.id, item]));
  const now = Date.now();
  // While a rename field or export formats are open the list stands still, whatever main or the clock says: a row put
  // elsewhere would lose what is typed in it. Only a deleted chat's row goes.
  const still = [renaming, exporting].some((id) => id !== null && newest.has(id));
  const days = (still ? drawn.current : chatDayGroups(chatListItems(found ?? chatsInView(chats, filter), activeId), now))
    .map(({ label, items }) => ({ label, items: items.flatMap(({ id }) => newest.get(id) ?? []) }))
    .filter(({ items }) => items.length > 0);
  drawn.current = days;
  const empty = searching ? (results !== null ? CHAT_HISTORY_WORDS.noMatch : null) : filter === 'archived' ? CHAT_HISTORY_WORDS.noArchived : CHAT_HISTORY_WORDS.noActive;
  const row = (item: ChatListItem) => {
    const actions: RowActions = {
      rename: () => setRenaming(item.id),
      archive: () => {
        closeEditors(item.id);
        void agentActions.archiveChat(item.id, !item.archived);
      },
      exportChat: () => setExporting(exporting === item.id ? null : item.id),
      remove: () => void agentActions.deleteChat(item.id),
    };
    return (
      <li key={item.id} className="agent-chat-item" data-testid="agent-chat-item" data-selected={item.selected} data-running={item.running} data-archived={item.archived}>
        {renaming === item.id ? (
          <RenameField chatId={item.id} title={item.title} onDone={() => setRenaming(null)} />
        ) : (
          <button
            type="button"
            className="agent-chat-select"
            aria-current={item.selected ? 'true' : undefined}
            onClick={() => {
              void agentActions.selectChat(item.id);
              onSelected();
            }}
          >
            {item.running ? <span className="agent-dot" aria-hidden="true" /> : null}
            <span className="agent-chat-text">
              <span className="agent-chat-title" data-testid="agent-chat-title">
                <bdi dir="auto">{item.title}</bdi>
              </span>
              {item.match !== undefined ? <Snippet match={item.match} /> : null}
            </span>
            {item.selected ? (
              <span className="agent-chip">{AGENT_CHAT_LIST_WORDS.openNow}</span>
            ) : (
              <span className="agent-chat-time" data-testid={AGENT_POLISH_TEST_IDS.chatTime}>
                {chatTime(item.updatedAt, now)}
              </span>
            )}
          </button>
        )}
        {item.selected ? <OpenChatActions item={item} exporting={exporting === item.id} actions={actions} /> : <ChatMenu item={item} exporting={exporting === item.id} actions={actions} />}
        {exporting === item.id ? <ExportButtons chatId={item.id} title={item.title} /> : null}
      </li>
    );
  };
  return (
    <>
      <div className="agent-scroll">
        <div className="agent-chats-tools">
          <input
            type="search"
            className="agent-text-field"
            data-testid="agent-chats-search"
            aria-label={CHAT_HISTORY_WORDS.searchLabel}
            placeholder={CHAT_HISTORY_WORDS.searchPlaceholder}
            maxLength={CHAT_SEARCH_MAX_CHARS}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              closeEditors();
            }}
          />
          <ChipGroup label={CHAT_HISTORY_WORDS.filterLabel}>
            {CHAT_LIST_FILTERS.map((value) => (
              <Chip
                key={value}
                data-testid={`agent-chats-filter-${value}`}
                pressed={filter === value}
                onClick={() => {
                  setFilter(value);
                  setResults(null);
                  closeEditors();
                }}
              >
                {value === 'active' ? CHAT_HISTORY_WORDS.active : CHAT_HISTORY_WORDS.archived}
              </Chip>
            ))}
          </ChipGroup>
        </div>
        {days.length === 0 && empty !== null ? (
          <p className="agent-section-text agent-muted" role="status" data-testid={searching ? 'agent-chats-no-match' : 'agent-chats-view-empty'}>
            {empty}
          </p>
        ) : null}
        <div className="agent-chat-days" data-testid="agent-chats">
          {days.map((group) => (
            <section key={group.label} aria-label={group.label}>
              <h3 className="agent-caps" data-testid={AGENT_POLISH_TEST_IDS.day}>
                {group.label}
              </h3>
              <ul className="agent-chats">{group.items.map(row)}</ul>
            </section>
          ))}
        </div>
      </div>
      {retention}
    </>
  );
}
