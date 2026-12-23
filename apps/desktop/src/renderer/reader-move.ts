/**
 * Calls `moved` whenever the focus goes to a control or the pointer is pressed, with where: what a
 * focus still to be given (a field or a panel that is not there yet) must give way to, also once the
 * reader's focus has left there again. Answers a function that stops.
 */
export function onReaderMove(moved: (target: EventTarget | null) => void): () => void {
  if (typeof document === 'undefined') return () => undefined;
  const listener = (event: Event) => moved(event.target);
  for (const type of ['focusin', 'pointerdown']) document.addEventListener(type, listener, true);
  return () => {
    for (const type of ['focusin', 'pointerdown']) document.removeEventListener(type, listener, true);
  };
}
