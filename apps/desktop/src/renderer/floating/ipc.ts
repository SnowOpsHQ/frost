import type { AppRouter } from '@app/ipc-contract';
import { createIpcClient } from '@app/ipc-contract/renderer';
import type { FloatingAnswerInput } from '@app/specs/floating-view.schema';
import type { FloatingLeave } from '@app/specs/floating-view.spec';

// The floating view's IPC client: `floating.*`, which is all its bridge sends and all main takes from it
// (`FLOATING_PROCEDURES`). An IPC failure is a "no": nothing here is worth more than another try.

const { floating } = createIpcClient<AppRouter>();
const no = (): false => false;
const ignore = (): void => {};

export const floatingActions = {
  watch: (sinceVersion: number) => floating.watch.query({ sinceVersion }),
  /** The height the content for `key` needs; the place is main's. */
  measured: (key: string, height: number) => floating.measured.mutate({ key, height }).catch(ignore),
  leave: (to: FloatingLeave) => floating.leave.mutate({ to }).catch(ignore),
  search: (tabId: number, text: string, matchCase: boolean) => floating.search.mutate({ tabId, text, matchCase }).catch(no),
  step: (tabId: number, forward: boolean) => floating.step.mutate({ tabId, forward }).catch(no),
  goTo: (tabId: number, reading: number, ordinal: number) => floating.goTo.mutate({ tabId, reading, ordinal }).catch(no),
  closeFind: (tabId: number) => floating.closeFind.mutate({ tabId }).catch(no),
  /** Resolves whether the answer was taken. */
  answer: (input: FloatingAnswerInput) => floating.answerPermission.mutate(input).catch(no),
};
