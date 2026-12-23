import { PAGE_CHANGED_MESSAGE, type PageStart } from '@app/specs/page-ref.spec';

/** The line for what came of asking main to start something about the page (`PageStart`): the page changed is its own answer, not a failed start. */
export function pageStartMessage(outcome: PageStart, started: string, notStarted: string, pageChanged: string = PAGE_CHANGED_MESSAGE): string {
  if (outcome === 'started') return started;
  return outcome === 'page-changed' ? pageChanged : notStarted;
}
