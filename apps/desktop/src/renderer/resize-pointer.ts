/** Keep a separator's drag tied to its pointer. If the pointer is gone
 * before capture, its release may land outside the edge or never come.
 * Return a cleanup for normal completion, cancellation and unmount. */
export function captureResize(element: HTMLElement, pointerId: number, finish: () => void): () => void {
  try {
    element.setPointerCapture(pointerId);
    if (element.hasPointerCapture(pointerId)) {
      return () => {
        if (element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId);
      };
    }
  } catch {
    // A release can overtake the press before the renderer handles it.
  }
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  const released = (event: PointerEvent) => {
    if (event.pointerId === pointerId && (event.type !== 'pointermove' || (event.buttons & 1) === 0)) finish();
  };
  window.addEventListener('pointerup', released, options);
  window.addEventListener('pointercancel', released, options);
  window.addEventListener('pointermove', released, options);
  window.addEventListener('pointerdown', (event) => {
    if (event.button === 0) finish();
  }, options);
  window.addEventListener('blur', finish, { signal: controller.signal });
  return () => controller.abort();
}
