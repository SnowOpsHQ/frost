/**
 * Where an action began. The answer is for later: whether focus is still there (or was lost with the control
 * that had it), so an answer that arrives after the user moved on does not take it from them.
 */
export function focusHeld(): () => boolean {
  const began = document.activeElement;
  return () => {
    const now = document.activeElement;
    return now === began || now === null || now === document.body;
  };
}
