import type { FloatingRect } from '@app/specs/floating-view.spec';

/** Whether the floating view (`BrowserState.floatingAt`: where main has it in the window) lies over any of `el`. */
export function liesOver(at: FloatingRect | null, el: Element): boolean {
  if (at === null) return false;
  const { left, right, top, bottom } = el.getBoundingClientRect();
  return at.x < right && left < at.x + at.width && at.y < bottom && top < at.y + at.height;
}
