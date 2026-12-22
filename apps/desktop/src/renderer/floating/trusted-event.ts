/**
 * Whether the browser made `event` from what a person did (a pointer, a key, an assistive technology), not a script.
 * A module of its own so that jsdom tests, whose events are never trusted, can stand in for the browser.
 */
export const isTrustedEvent = (event: Event): boolean => event.isTrusted;
