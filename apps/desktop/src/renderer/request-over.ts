import { floatingBounds } from '@app/specs/floating-view.spec';

/**
 * Whether a permission request on screen (`BrowserState.floating`) can lie over `el`: it is in the same columns of the
 * window as the card that hangs under the Address Bar. The card's height is its own affair, so the rows aren't compared.
 */
export function requestCanCover(el: Element): boolean {
  const address = document.querySelector('.chrome-row .address')?.getBoundingClientRect();
  const page = { x: 0, y: 0, width: innerWidth, height: innerHeight };
  const card = floatingBounds({ find: false, prompt: true }, innerHeight, { window: [innerWidth, innerHeight], page, addressX: address?.x ?? null });
  const { left, right } = el.getBoundingClientRect();
  return card.x < right && left < card.x + card.width;
}
