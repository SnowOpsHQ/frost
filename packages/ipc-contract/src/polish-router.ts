import { TRPCError } from '@trpc/server';
import {
  FindCloseInputSchema,
  FindSearchInputSchema,
  FindStepInputSchema,
  FitWindowButtonsInputSchema,
  HistoryClearRangeInputSchema,
  HistoryListInputSchema,
  HistoryRemoveInputSchema,
  HistoryRetentionResultSchema,
  HistoryRetentionSettingsSchema,
  HistoryPageAnswerSchema,
  JumpBackInAnswerSchema,
  SetSearchEngineInputSchema,
  SetWindowThemeInputSchema,
} from '@app/specs/browser-polish.schema';
import { IPC_INTERNAL_ERROR_CODE } from '@app/specs/ipc-transport.spec';
import { enforceSender, middleware, publicProcedure, router } from './trpc';

// Browser polish ↔ main (Phase 2.5 Task 6; spec `browser-polish.schema.ts`; acceptance
// `browser-polish.feature.md`, Router). Every procedure starts `publicProcedure.use(enforceSender)`;
// a context without the service fails closed with a masked internal error.

const requireFind = middleware(({ ctx, next }) => {
  const find = ctx.services?.find;
  if (!find) throw new TRPCError({ code: IPC_INTERNAL_ERROR_CODE, message: 'find service unavailable' });
  return next({ ctx: { ...ctx, find } });
});

const requireHistory = middleware(({ ctx, next }) => {
  const history = ctx.services?.history;
  if (!history) throw new TRPCError({ code: IPC_INTERNAL_ERROR_CODE, message: 'history service unavailable' });
  return next({ ctx: { ...ctx, history } });
});

const requireSettings = middleware(({ ctx, next }) => {
  const settings = ctx.services?.settings;
  if (!settings) throw new TRPCError({ code: IPC_INTERNAL_ERROR_CODE, message: 'settings service unavailable' });
  return next({ ctx: { ...ctx, settings } });
});

/** Find in page: `open` answers `null`; `search` / `step` / `close` whether the tab had an open bar. */
export const findRouter = router({
  open: publicProcedure
    .use(enforceSender)
    .use(requireFind)
    .mutation(({ ctx }) => {
      ctx.find.open();
      return null;
    }),
  search: publicProcedure
    .use(enforceSender)
    .use(requireFind)
    .input(FindSearchInputSchema)
    .mutation(({ ctx, input }) => ctx.find.search(input.tabId, input.text, input.matchCase) === true),
  step: publicProcedure
    .use(enforceSender)
    .use(requireFind)
    .input(FindStepInputSchema)
    .mutation(({ ctx, input }) => ctx.find.step(input.tabId, input.forward) === true),
  close: publicProcedure
    .use(enforceSender)
    .use(requireFind)
    .input(FindCloseInputSchema)
    .mutation(({ ctx, input }) => ctx.find.close(input.tabId) === true),
});

/**
 * The History view, the new-tab page and Reopen Closed Tab: `list` a page of visits, `jumpBackIn` the
 * tiles, `remove` / `clearAll` whether they deleted, `reopenClosedTab` the reopened tab's id (`null`:
 * none), `show` `null`. Phase 11 Task 10: `retention` the retention settings (schema-checked),
 * `setRetention` `stored` / `cancelled` / `failed` (main asks before a change that deletes visits),
 * `clearRange` whether it cleared.
 */
export const historyRouter = router({
  list: publicProcedure
    .use(enforceSender)
    .use(requireHistory)
    .input(HistoryListInputSchema)
    .output(HistoryPageAnswerSchema)
    .query(({ ctx, input }) => (input.projectId === undefined ? ctx.history.list(input.query, input.after, input.limit) : ctx.history.list(input.query, input.after, input.limit, input.projectId))),
  jumpBackIn: publicProcedure
    .use(enforceSender)
    .use(requireHistory)
    .output(JumpBackInAnswerSchema)
    .query(({ ctx }) => ctx.history.jumpBackIn()),
  remove: publicProcedure
    .use(enforceSender)
    .use(requireHistory)
    .input(HistoryRemoveInputSchema)
    .mutation(async ({ ctx, input }) => (await ctx.history.remove(input.url)) === true),
  clearAll: publicProcedure
    .use(enforceSender)
    .use(requireHistory)
    .mutation(async ({ ctx }) => (await ctx.history.clearAll()) === true),
  reopenClosedTab: publicProcedure
    .use(enforceSender)
    .use(requireHistory)
    .mutation(({ ctx }) => {
      const id = ctx.history.reopenClosedTab();
      return typeof id === 'number' ? id : null;
    }),
  show: publicProcedure
    .use(enforceSender)
    .use(requireHistory)
    .mutation(({ ctx }) => {
      ctx.history.show();
      return null;
    }),
  retention: publicProcedure
    .use(enforceSender)
    .use(requireHistory)
    .output(HistoryRetentionSettingsSchema)
    .query(({ ctx }) => ctx.history.retention()),
  setRetention: publicProcedure
    .use(enforceSender)
    .use(requireHistory)
    .input(HistoryRetentionSettingsSchema)
    .output(HistoryRetentionResultSchema)
    .mutation(({ ctx, input }) => ctx.history.setRetention(input)),
  clearRange: publicProcedure
    .use(enforceSender)
    .use(requireHistory)
    .input(HistoryClearRangeInputSchema)
    .mutation(async ({ ctx, input }) => (await ctx.history.clearRange(input.range)) === true),
});

/**
 * Local preferences: `setSearchEngine` whether the search engine was stored. The chrome reads the
 * engine in use from the browser state (`browser.watch`), not from here.
 */
export const settingsRouter = router({
  fitWindowButtons: publicProcedure
    .use(enforceSender)
    .use(requireSettings)
    .input(FitWindowButtonsInputSchema)
    .mutation(({ ctx }) => {
      const id = ctx.sender?.windowId;
      if (typeof id === 'number') ctx.settings.fitWindowButtons(id);
      return null;
    }),
  setWindowTheme: publicProcedure
    .use(enforceSender)
    .use(requireSettings)
    .input(SetWindowThemeInputSchema)
    .mutation(({ ctx, input }) => {
      const id = ctx.sender?.windowId;
      if (typeof id === 'number') ctx.settings.setWindowTheme(id, input.theme);
      return null;
    }),
  setSearchEngine: publicProcedure
    .use(enforceSender)
    .use(requireSettings)
    .input(SetSearchEngineInputSchema)
    .mutation(async ({ ctx, input }) => (await ctx.settings.setSearchEngine(input.engine)) === true),
});
