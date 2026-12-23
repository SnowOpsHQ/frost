import { TRPCError } from '@trpc/server';
import { WatchInputSchema } from '@app/specs/browser.spec';
import {
  FloatingAnswerInputSchema,
  FloatingCloseFindInputSchema,
  FloatingGoToInputSchema,
  FloatingLeaveInputSchema,
  FloatingMeasuredInputSchema,
  FloatingSearchInputSchema,
  FloatingStateSchema,
  FloatingStepInputSchema,
} from '@app/specs/floating-view.schema';
import { IPC_INTERNAL_ERROR_CODE } from '@app/specs/ipc-transport.spec';
import { longPoll } from './long-poll';
import { enforceSender, middleware, publicProcedure, router } from './trpc';

// The floating view ↔ main (`floating-view.feature.md`). `enforceSender` lets the floating view call exactly
// this router, and nothing else call it: a procedure added here widens what that view can do, so
// `FLOATING_PROCEDURES` must name it too (`floating-procedures-are-the-floating-router`).

const requireFloating = middleware(({ ctx, next }) => {
  const floating = ctx.services?.floating;
  if (!floating) throw new TRPCError({ code: IPC_INTERNAL_ERROR_CODE, message: 'floating service unavailable' });
  return next({ ctx: { ...ctx, floating } });
});

export const floatingRouter = router({
  watch: publicProcedure
    .use(enforceSender)
    .use(requireFloating)
    .input(WatchInputSchema)
    .output(FloatingStateSchema)
    .query(({ ctx, input }) => longPoll(ctx.floating, input.sinceVersion)),
  measured: publicProcedure
    .use(enforceSender)
    .use(requireFloating)
    .input(FloatingMeasuredInputSchema)
    .mutation(({ ctx, input }) => {
      ctx.floating.measured(input.key, input.height);
      return null;
    }),
  leave: publicProcedure
    .use(enforceSender)
    .use(requireFloating)
    .input(FloatingLeaveInputSchema)
    .mutation(({ ctx, input }) => {
      ctx.floating.leave(input.to);
      return null;
    }),
  search: publicProcedure
    .use(enforceSender)
    .use(requireFloating)
    .input(FloatingSearchInputSchema)
    .mutation(({ ctx, input }) => ctx.floating.search(input.tabId, input.text, input.matchCase) === true),
  step: publicProcedure
    .use(enforceSender)
    .use(requireFloating)
    .input(FloatingStepInputSchema)
    .mutation(({ ctx, input }) => ctx.floating.step(input.tabId, input.forward) === true),
  goTo: publicProcedure
    .use(enforceSender)
    .use(requireFloating)
    .input(FloatingGoToInputSchema)
    .mutation(({ ctx, input }) => ctx.floating.goTo(input.tabId, input.reading, input.ordinal) === true),
  closeFind: publicProcedure
    .use(enforceSender)
    .use(requireFloating)
    .input(FloatingCloseFindInputSchema)
    .mutation(({ ctx, input }) => ctx.floating.closeFind(input.tabId) === true),
  answerPermission: publicProcedure
    .use(enforceSender)
    .use(requireFloating)
    .input(FloatingAnswerInputSchema)
    .mutation(({ ctx, input }) => ctx.floating.answerPermission(input) === true),
});
