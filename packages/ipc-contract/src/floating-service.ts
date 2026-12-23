import type { FloatingAnswerInput, FloatingState } from '@app/specs/floating-view.schema';
import type { FloatingLeave } from '@app/specs/floating-view.spec';

/**
 * The floating view as the `floating.*` procedures see it (`floating-view.feature.md`): the visible tab's find in
 * page and permission request. Only the floating view may call these (`callRejection`).
 */
export interface FloatingService {
  getState(): FloatingState;
  /** As `BrowserService.watch`, for this state. */
  watch(sinceVersion: number, signal?: AbortSignal): Promise<FloatingState>;
  /** The height the content for `key` needs; dropped for another key, clamped to the room there is. */
  measured(key: string, height: number): void;
  /** Keyboard focus leaves the view: back to the Address Bar, or on to the page. */
  leave(to: FloatingLeave): void;
  /** Runs `text` as a new find session in the tab's open bar (`''` clears the highlights); `false` if it has none. */
  search(tabId: number, text: string, matchCase: boolean): boolean;
  /** The next (`forward`) or previous match of the tab's open bar; `false` if it has none or no text. */
  step(tabId: number, forward: boolean): boolean;
  /** Goes to match `ordinal` of the list read as `reading`; `false` (nothing happens) if that list is no longer the tab's. */
  goTo(tabId: number, reading: number, ordinal: number): boolean;
  /** Closes the tab's bar and gives focus back where it was; `false` if it had none. */
  closeFind(tabId: number): boolean;
  /** Answers the request the view shows; `false` (a no-op) for any other id, and for an Allow that does not count. */
  answerPermission(input: FloatingAnswerInput): boolean;
}
