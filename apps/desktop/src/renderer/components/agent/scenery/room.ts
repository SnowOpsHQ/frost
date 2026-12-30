import { SCENERY_ROOM } from '@app/specs/agent-scenery.spec';

/** Between a scene and the words above it. */
const GAP = 12;

export interface Room {
  /** Px clear above the message box; negative once that much of the box has scrolled out of the foot. */
  readonly above: number;
  /** The message has scrolled in its field, so its words reach the box's top edge. */
  readonly full: boolean;
}

/**
 * Reports a scene's room, and again whenever it changes: above the box, what is left in the foot of the strip the
 * composer keeps, and in an empty chat (`blank`) the blank part of the thread down to it. What a scene draws stays
 * inside it.
 */
export function watchRoom(box: Element, blank: boolean, onRoom: (room: Room) => void): () => void {
  const foot = box.closest('.agent-foot');
  if (foot === null || typeof ResizeObserver === 'undefined') return () => undefined;
  const chat = blank ? (foot.parentElement?.querySelector('.agent-chat') ?? null) : null;
  const words = chat?.lastElementChild ?? null;
  const measure = () => {
    const { top } = box.getBoundingClientRect();
    // The foot scrolls in a low panel, and takes the strip with it.
    const strip = Math.min(SCENERY_ROOM.low, top - foot.getBoundingClientRect().top);
    // A notice or the ChatGPT line stands between the thread and the box.
    const covered = [...foot.children].some((part) => !part.contains(box) && part.getBoundingClientRect().height > 0);
    const clear = words === null || covered || strip < SCENERY_ROOM.low ? strip : top - words.getBoundingClientRect().bottom - GAP;
    onRoom({ above: Math.min(SCENERY_ROOM.tall, Math.max(strip, clear)), full: (box.querySelector('[data-slot="input-group-control"]')?.scrollTop ?? 0) > 0 });
  };
  const sizes = new ResizeObserver(measure);
  for (const part of [foot, box, chat, words]) if (part !== null) sizes.observe(part);
  // The foot's own scrolling, and the message's in its field.
  foot.addEventListener('scroll', measure, { capture: true, passive: true });
  return () => {
    sizes.disconnect();
    foot.removeEventListener('scroll', measure, { capture: true });
  };
}
