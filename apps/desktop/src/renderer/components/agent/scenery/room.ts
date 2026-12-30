import { SCENERY_ROOM } from '@app/specs/agent-scenery.spec';

/** Between a scene and the words above it. */
const GAP = 12;

/**
 * Reports the px clear above the message box, and again whenever they change: the strip the composer always keeps,
 * and in an empty chat (`blank`) the blank part of the thread down to it. What a scene draws stays inside them.
 */
export function watchRoom(box: Element, blank: boolean, onRoom: (px: number) => void): () => void {
  const foot = box.closest('.agent-foot');
  const chat = blank ? (foot?.parentElement?.querySelector('.agent-chat') ?? null) : null;
  const words = chat?.lastElementChild ?? null;
  if (foot === null || chat === null || words === null || typeof ResizeObserver === 'undefined') {
    onRoom(SCENERY_ROOM.low);
    return () => undefined;
  }
  const measure = () => {
    // A notice or the ChatGPT line stands between the thread and the box.
    const covered = [...foot.children].some((part) => !part.contains(box) && part.getBoundingClientRect().height > 0);
    const clear = box.getBoundingClientRect().top - words.getBoundingClientRect().bottom - GAP;
    onRoom(covered ? SCENERY_ROOM.low : Math.min(SCENERY_ROOM.tall, Math.max(SCENERY_ROOM.low, clear)));
  };
  const sizes = new ResizeObserver(measure);
  for (const part of [chat, words, foot]) sizes.observe(part);
  return () => sizes.disconnect();
}
